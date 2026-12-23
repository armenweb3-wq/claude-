/*
 * Sends Matchday's signals and results to a Telegram channel. Runs in GitHub Actions, not in the browser.
 *
 *   node scripts/telegram.mjs          send for real (needs the two secrets below)
 *   node scripts/telegram.mjs --dry    print what would be sent, change nothing
 *
 * Secrets (GitHub repo secrets, never in code): TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
 * Optional: TELEGRAM_TZ (time zone name for kick-off times, default UTC),
 *           SIGNAL_HOUR_UTC (morning picks, default 7), RECAP_HOUR_UTC (end-of-day recap, default 21).
 *
 * Morning: "Good morning" with the next bets priced near 1.20 and 1.40, plus one package. Prices only.
 * Results: each decided bet is a REPLY under the morning message that signalled it.
 * Evening: a recap of the day and the running record; on Sundays, a weekly summary.
 * What was sent is remembered in telegram-state.json, so nothing is sent twice.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { legResult } from "../lib/engine.mjs";
import "../lib/picks.js";
import "../lib/analysis.js";
import "../lib/news.js";
import "../lib/check.js";
import { advancePackageRun } from "./package-run.mjs";
import { logHistory } from "./history.mjs";

const P = globalThis.Picks, T = globalThis.Teams;
const STATE_FILE = new URL("../telegram-state.json", import.meta.url);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const LEAGUES = { soccer_epl: "Premier League", soccer_uefa_champs_league: "Champions League", soccer_spain_la_liga: "La Liga", soccer_germany_bundesliga: "Bundesliga", soccer_italy_serie_a: "Serie A" };
const DISCLAIMER = "Nothing here is certain. 18+.";

export const emptyState = () => ({ hello: false, lastSignalDay: "", lastRecapDay: "", lastWeeklyDay: "", tally: { won: 0, lost: 0 }, record: { since: "", good: { won: 0, lost: 0 }, ok: { won: 0, lost: 0 }, risky: { won: 0, lost: 0 }, none: { won: 0, lost: 0 }, package: { won: 0, lost: 0 } }, signals: {} });

const fmtTime = (iso, tz) => new Date(iso).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: tz }) + (tz === "UTC" ? " UTC" : "");
const dayKey = (d) => d.toISOString().slice(0, 10);

// What the message says about missing players. No team-news file at all: nothing is claimed.
const newsLines = (n) => !n ? [] : !n.checked ? ["❔ Missing players not checked for this game"] : n.lines.length ? n.lines.map((l) => `🚑 ${esc(l)}`) : ["✔️ No key players reported missing"];

// A reply under a pick already sent, when news since then would have stopped it.
export function changeWarning(legs, news, now) {
  const bad = legs.filter((l) => new Date(l.kickoff) > now).map((l) => ({ l, n: globalThis.News.forLeg(news, l) })).filter((x) => x.n.drop);
  if (!bad.length) return null;
  return ["⚠️ <b>SIGNAL CHANGED: skip this</b>", "", ...bad.flatMap((x) => [`<b>${esc(plain(x.l))}</b> · ${esc(x.l.match.replace(" vs ", " v "))}`, ...x.n.lines.map((s) => `🚑 ${esc(s)}`)])].join("\n");
}

// ---- morning picks ----
export const plain = (sel) => sel.type === "over_goals" ? `${Math.ceil(sel.line)} or more goals in the game` : sel.type === "under_goals" ? `${Math.floor(sel.line) + 0} or fewer goals in the game` : sel.label;

export function buildSignals(odds, now, tz = "UTC", analysis = null, news = null, checks = null) {
  const C = globalThis.Check, A = globalThis.Analysis, DOT = { good: "🟢 Good", ok: "🟡 OK", risky: "🔴 Risky" };
  const N = globalThis.News, newsOf = (c) => (news ? N.forEvent(news, c.sel, c.e) : null);
  const readOf = (c) => {   // missing key players cap a pick at OK
    const r = analysis ? A.assess(c.sel, c.e, analysis) : null;
    return r && r.level === "good" && newsOf(c) && newsOf(c).cap ? { ...r, level: "ok" } : r;
  };
  const aiOf = (c) => C.of(checks, c.sel);
  const playable = (c) => !(newsOf(c) && newsOf(c).drop) && rank(c) >= 0 && !(aiOf(c) && aiOf(c).verdict === "skip");   // Risky, key players out, or the AI said skip: not sent
  const rank = (c) => { const r = readOf(c); return r ? (r.level === "good" ? 2 : r.level === "ok" ? 1 : -1) : 0; };
  const end = new Date(now); end.setUTCDate(end.getUTCDate() + 2); end.setUTCHours(0, 0, 0, 0);   // today and tomorrow
  const events = ((odds && odds.sports && odds.sports.football) || [])
    .filter((e) => new Date(e.commence) > now && new Date(e.commence) < end);
  const day = dayKey(now), items = [], shown = [], seen = new Set();   // one pick per game, across both price bands
  for (const band of [1.2, 1.4]) {
    const cands = P.betsInBand(events, band).filter(playable), picks = [];
    for (const c of cands) { const k = P.gameKey(c.e); if (seen.has(k)) continue; seen.add(k); picks.push(c); if (picks.length === 3) break; }
    picks.forEach((c, i) => {
      items.push({ id: `${day}-s${band}-${i + 1}`, kind: "single", odds: c.price, legs: [c.sel], level: (readOf(c) || {}).level || "none" });
      shown.push(c);
    });
  }
  shown.sort((x, y) => rank(y) - rank(x) || new Date(x.e.commence) - new Date(y.e.commence));
  const NEW = "🚨 <b>NEW SIGNAL!</b>";
  const textOf = new Map();
  shown.forEach((c) => {
    const r = readOf(c), id = items.find((it) => it.legs[0] === c.sel).id, n = newsOf(c), ai = aiOf(c);
    // short on purpose: the game, the bet, the price, the time, how good. Extra lines only when something is wrong.
    textOf.set(id, [NEW, "", `⚽ <b>${esc(c.e.home)} v ${esc(c.e.away)}</b>`, `👉 Bet: <b>${esc(plain(c.sel))}</b>`,
      `💶 Odds <b>${c.price.toFixed(2)}</b>${r ? " · " + DOT[r.level] : ""}`, `🕐 ${fmtTime(c.e.commence, tz)}`,
      ...newsLines(n), ...(ai && ai.verdict === "warn" ? [`${ai.title}${ai.reason ? ": " + esc(ai.reason) : ""}`] : [])].join("\n"));
  });
  const pkg = P.buildPackage(P.betsInBand(events, 1.2).filter((c) => rank(c) >= 0 && playable(c)).sort((x, y) => rank(y) - rank(x)), 3);
  if (pkg) {
    const o = P.combined(pkg), id = `${day}-pkg-1`;
    items.push({ id, kind: "package", odds: o, legs: pkg.map((c) => c.sel) });
    textOf.set(id, [NEW, "", `📦 <b>One bet, ${pkg.length} games</b> (all must win)`, `💶 Odds <b>${o.toFixed(2)}</b>`,
      ...pkg.map((c, i) => `\n${i + 1}. <b>${esc(c.e.home)} v ${esc(c.e.away)}</b>\n👉 ${esc(plain(c.sel))} · 🕐 ${fmtTime(c.e.commence, tz)}`)].join("\n"));
  }
  // best-looking first, the package last; each signal is its own message so its result can reply right under it
  const order = [...shown.map((c) => items.find((it) => it.legs[0] === c.sel).id), ...items.filter((it) => it.kind === "package").map((it) => it.id)];
  items.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
  items.forEach((it) => { it.text = textOf.get(it.id); });
  const head = `☀️ <b>Today's picks</b> · ${new Date(now).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz })}`;
  if (!items.length) {
    // prices exist but nothing near our targets: say so once; no prices at all: stay quiet
    return events.length ? { items: [], text: `${head}\n\nNothing is priced near 1.20 or 1.40 today. No picks, back tomorrow.` } : null;
  }
  return { items, text: head };
}

const gameOf = (leg, matches) => T.findMatch(leg.match, matches, leg.kickoff);
// "won" | "lost" | null (still waiting). A package loses as soon as one game misses.
export function settle(sig, matches) {
  const rs = sig.legs.map((l) => legResult(l, gameOf(l, matches)));
  if (rs.some((r) => r === false)) return "lost";
  if (rs.every((r) => r === true)) return "won";
  return null;
}
const scoreOf = (m) => m && m.homeScore != null && m.awayScore != null ? `${m.homeScore}-${m.awayScore}` : "";
const recordLine = (t) => `Record since the channel started: <b>${t.won} won · ${t.lost} lost</b>`;

// The reply sent under the morning message for ONE decided bet.
export function buildReply(sig, result, matches) {
  const icon = result === "won" ? "✅" : result === "void" ? "➖" : "❌";
  const word = result === "won" ? "WON" : result === "void" ? "NO RESULT FOUND (not counted)" : "LOST";
  const game = (l) => { const m = gameOf(l, matches); return `<b>${esc(l.match.replace(" vs ", " v "))}</b>${m && scoreOf(m) ? ` ${scoreOf(m)}` : ""}\n👉 ${esc(plain(l))}`; };
  if (sig.kind === "single") return [`${icon} <b>${word}</b> · odds ${sig.odds.toFixed(2)}`, "", game(sig.legs[0])].join("\n");
  const mark = (l) => { const r = legResult(l, gameOf(l, matches)); return r === true ? "✅" : r === false ? "❌" : "⏳"; };
  return [`${icon} <b>${word}</b> · ${sig.legs.length} games together · odds ${sig.odds.toFixed(2)}`, ...sig.legs.map((l) => `\n${mark(l)} ${game(l)}`)].join("\n");
}

// What a goal means for a pick that is still open: plain words, or nothing when the score alone says nothing.
export function goalNote(leg, m) {
  const total = m.homeScore + m.awayScore, line = Number(leg.line);
  if (leg.type === "over_goals") return total > line ? "✅ This pick is already done" : `Still needs ${Math.floor(line) + 1 - total} more goal${Math.floor(line) + 1 - total === 1 ? "" : "s"}`;
  if (leg.type === "under_goals") return total > line ? "❌ Too many goals, this pick is lost" : `Still alive: room for ${Math.floor(line) - total} more goal${Math.floor(line) - total === 1 ? "" : "s"}`;
  if (leg.type === "team_win" || leg.type === "double_chance") {
    const s = T.side(m, leg.team); if (!s) return null;
    const diff = s === "home" ? m.homeScore - m.awayScore : m.awayScore - m.homeScore;
    return diff > 0 ? "👍 Your side is ahead" : diff === 0 ? (leg.type === "double_chance" ? "👍 Level, which is enough" : "Level, your side needs a goal") : (leg.type === "double_chance" ? "Behind, needs to level" : "Your side is behind");
  }
  return null;
}

const todays = (st, day) => Object.values(st.signals).filter((s) => s.id.startsWith(day));
const count = (list) => ({ won: list.filter((s) => s.result === "won").length, lost: list.filter((s) => s.result === "lost").length, wait: list.filter((s) => !s.result).length });
const nameOf = (s) => s.kind === "package" ? `${s.legs.length} games together` : `${s.legs[0].match.replace(" vs ", " v ")}: ${plain(s.legs[0])}`;

// One pass. send(text, replyToMessageId) returns the Telegram message id. Never mutates its input.
export async function run({ odds, matches, state, now, tz = "UTC", signalHour = 7, recapHour = 21, analysis = null, news = null, checks = null, packageRun = false, send }) {
  const st = JSON.parse(JSON.stringify(state || emptyState()));
  const sent = [];
  const out = async (text, replyTo) => { const id = await send(text, replyTo); sent.push({ text, replyTo }); return id; };
  const day = dayKey(now);
  try {
    if (!st.hello) {
      await out("⚽ <b>Matchday is on.</b>\nEvery morning: the day's picks.\nWhen a game is finished, the result comes as a reply under the pick.\nIn the evening: a short summary.");
      st.hello = true;
    }

    // a goal in a game an open pick depends on: one short reply under that pick, with what it means
    const told = new Set();   // a game in two picks is told once, under the first
    for (const sig of Object.values(st.signals)) {
      if (sig.result || !sig.msgId) continue;
      sig.seen = sig.seen || {};
      for (const l of sig.legs) {
        const m = gameOf(l, matches), tag = l.match + "|" + l.label;
        if (!m || !(m.status === "IN_PLAY" || m.status === "PAUSED") || m.homeScore == null || m.awayScore == null) continue;
        const now_ = `${m.homeScore}-${m.awayScore}`, before = sig.seen[tag] || "0-0";
        if (now_ === before) continue;
        const was = before.split("-").reduce((a, b) => a + Number(b), 0);
        sig.seen[tag] = now_;
        if (m.homeScore + m.awayScore <= was) continue;   // a corrected score, not a goal
        if (told.has(l.match + now_)) continue;
        told.add(l.match + now_);
        const note = goalNote(l, m);
        await out([`⚽ <b>GOAL</b> · ${esc(m.home)} ${now_} ${esc(m.away)}`, `👉 ${esc(plain(l))}`, ...(note ? [esc(note)] : [])].join("\n"), sig.msgId);
      }
    }

    // results first: one reply per decided bet, under the message that signalled it
    for (const sig of Object.values(st.signals)) {
      if (sig.result) continue;
      let r = settle(sig, matches);
      if (!r && now - new Date(sig.legs.map((l) => l.kickoff).sort().pop()) > 3 * 86400000) r = "void";   // never found: stop waiting
      if (!r) continue;
      await out(buildReply(sig, r, matches), sig.msgId);
      sig.result = r;
      if (r === "won") st.tally.won++; else if (r === "lost") st.tally.lost++;
      if (r === "won" || r === "lost") {   // the track record: how each kind of pick really did
        st.record = st.record || emptyState().record;
        const bucket = sig.kind === "package" ? "package" : (sig.level || "none");
        st.record[bucket] = st.record[bucket] || { won: 0, lost: 0 };
        st.record[bucket][r]++;
        st.record.since = st.record.since || now.toISOString().slice(0, 10);
      }
    }

    // news since a pick went out: say once, under that pick
    if (news) {
      const run_ = st.packageRun;
      const open = [...Object.values(st.signals).filter((s) => !s.result), ...((run_ && run_.bets) || []).filter((b) => b.result === "pending")];
      for (const s of open) {
        if (s.warned || !s.msgId) continue;
        const text = changeWarning(s.legs || s.selections, news, now);
        if (text) { await out(text, s.msgId); s.warned = true; }
      }
    }

    // about an hour before kick-off: the last check, once per game, as a reply under the pick
    if (checks) {
      const run_ = st.packageRun;
      for (const s of [...Object.values(st.signals).filter((x) => !x.result), ...((run_ && run_.bets) || []).filter((b) => b.result === "pending")]) {
        if (!s.msgId) continue;
        for (const l of s.legs || s.selections) {
          const c = globalThis.Check.of(checks, l), tag = l.match + "|" + l.label;
          if (!c || c.stage !== "final" || new Date(l.kickoff) <= now || (s.confirmed || []).includes(tag)) continue;
          const head = c.verdict === "keep" ? "✅ <b>CONFIRMED before kick-off</b>" : c.verdict === "warn" ? "⚠️ <b>CAREFUL before kick-off</b>" : "⛔ <b>SIGNAL CHANGED: skip this</b>";
          await out([head, `<b>${esc(plain(l))}</b> · ${esc(l.match.replace(" vs ", " v "))}`, ...(c.reason ? [esc(c.reason)] : []), ...(c.source ? [esc(c.source)] : [])].join("\n"), s.msgId);
          s.confirmed = [...(s.confirmed || []), tag];
        }
      }
    }

    // one morning message a day, once the morning is here and the prices are fresh
    const fresh = odds && odds.updatedAt && now - new Date(odds.updatedAt) < 24 * 3600000;
    if (fresh && st.lastSignalDay !== day && now.getUTCHours() >= signalHour) {
      const sig = buildSignals(odds, now, tz, analysis, news, checks);
      if (sig) {
        if (!sig.items.length) await out(sig.text);
        for (const it of sig.items) {   // one message per signal; one already sent (an earlier run broke off) is never sent twice
          if (st.signals[it.id]) continue;
          const { text, ...item } = it;
          const msgId = await out(text);
          st.signals[it.id] = { ...item, sent: now.toISOString(), msgId, result: null };
        }
        st.lastSignalDay = day;
      }
    }

    // end of day: how today's picks went
    if (st.lastRecapDay !== day && now.getUTCHours() >= recapHour && st.lastSignalDay === day) {
      const list = todays(st, day), c = count(list);
      if (list.length) {
        const lines = [`🌙 <b>End of day</b>`, "", `Today: <b>${c.won} won · ${c.lost} lost${c.wait ? ` · ${c.wait} still waiting` : ""}</b>`, ""];
        list.forEach((s) => lines.push(`${s.result === "won" ? "✅" : s.result === "lost" ? "❌" : s.result === "void" ? "➖" : "⏳"} ${esc(nameOf(s))} · ${s.odds.toFixed(2)}`));
        lines.push("", recordLine(st.tally));
        await out(lines.join("\n"), list[0].msgId);
      }
      st.lastRecapDay = day;
    }

    // Sundays, after the recap hour: the week
    if (now.getUTCDay() === 0 && now.getUTCHours() >= recapHour && st.lastWeeklyDay !== day) {
      const week = Object.values(st.signals).filter((s) => now - new Date(s.sent) < 7 * 86400000);
      if (week.length) {
        const c = count(week);
        await out([`📅 <b>This week</b>`, "", `<b>${c.won} won · ${c.lost} lost${c.wait ? ` · ${c.wait} waiting` : ""}</b> from ${week.length} picks`, "", recordLine(st.tally)].join("\n"));
      }
      st.lastWeeklyDay = day;
    }
    if (packageRun) await advancePackageRun(st, { odds, matches, analysis, news, now, tz, out });
  } catch (e) { return { state: st, sent, error: e }; }   // keep what did go out, so nothing is sent twice
  // kept for a year: the app's Days page shows past picks from this file
  for (const [k, s] of Object.entries(st.signals)) if (s.result && now - new Date(s.sent) > 400 * 86400000) delete st.signals[k];
  return { state: st, sent };
}

async function main() {
  const dry = process.argv.includes("--dry");
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!dry && (!token || !chat)) { console.log("Telegram is not set up yet (no TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID). Nothing sent."); return; }
  const read = (f, dflt) => { try { return JSON.parse(readFileSync(new URL("../" + f, import.meta.url), "utf8")); } catch { return dflt; } };
  const odds = read("odds.json", null), live = read("live.json", { matches: [] });
  const state = existsSync(STATE_FILE) ? { ...emptyState(), ...JSON.parse(readFileSync(STATE_FILE, "utf8")) } : emptyState();
  let n = 0;
  const send = async (text, replyTo) => {
    if (dry) { console.log(`---- would send${replyTo ? " (reply)" : ""} ----\n` + text + "\n"); return ++n; }
    const body = { chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true };
    if (replyTo) body.reply_parameters = { message_id: replyTo, allow_sending_without_reply: true };
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.ok) throw new Error(`Telegram refused the message (${res.status}): ${j.description || "no reason given"}`);
    return j.result.message_id;
  };
  const tz = process.env.TELEGRAM_TZ || "UTC", signalHour = +(process.env.SIGNAL_HOUR_UTC || 7), recapHour = +(process.env.RECAP_HOUR_UTC || 21);
  const result = await run({ odds, matches: live.matches || [], analysis: read("analysis.json", null) || live.analysis || null, news: read("team-news.json", null), checks: read("ai-checks.json", null), state, now: new Date(), tz, signalHour, recapHour, packageRun: true, send });
  try { result.state.history = logHistory(result.state.history, { odds, analysis: read("analysis.json", null) || live.analysis || null, news: read("team-news.json", null), checks: read("ai-checks.json", null), matches: live.matches || [], now: new Date() }); }
  catch (e) { console.log("::warning title=History not saved::" + e.message); }
  if (!dry) writeFileSync(STATE_FILE, JSON.stringify(result.state, null, 1) + "\n");
  console.log(dry ? `dry run: ${result.sent.length} message(s)` : `sent ${result.sent.length} message(s)`);
  // A failed send must not stop the job: the scores and the new data still have to be saved. It is tried again next run,
  // and the reason shows as a red note on the run.
  if (result.error) console.log(`::error title=Telegram did not send::${result.error.message}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
