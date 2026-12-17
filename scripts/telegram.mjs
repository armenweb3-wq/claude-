/*
 * Sends Matchday's signals and results to a Telegram channel. Runs in GitHub Actions, not in the browser.
 *
 *   node scripts/telegram.mjs          send for real (needs the two secrets below)
 *   node scripts/telegram.mjs --dry    print what would be sent, change nothing
 *
 * Secrets (GitHub repo secrets, never in code): TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
 * Optional: TELEGRAM_TZ (a time zone name for kick-off times, default UTC), SIGNAL_HOUR_UTC (default 7).
 *
 * Signals: once a day, the next bets priced near 1.20 and 1.40 plus one package. Prices only.
 * Results: one message whenever signalled bets are decided (every leg of a package must win).
 * What was sent is remembered in telegram-state.json, so nothing is sent twice.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { legResult } from "../lib/engine.mjs";
import "../lib/picks.js";

const P = globalThis.Picks, T = globalThis.Teams;
const STATE_FILE = new URL("../telegram-state.json", import.meta.url);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const LEAGUES = { soccer_epl: "Premier League", soccer_uefa_champs_league: "Champions League", soccer_spain_la_liga: "La Liga", soccer_germany_bundesliga: "Bundesliga", soccer_italy_serie_a: "Serie A" };
const DISCLAIMER = "Prices only: no injuries or line-ups. None of these is certain. 18+.";

export const emptyState = () => ({ hello: false, lastSignalDay: "", tally: { won: 0, lost: 0 }, signals: {} });

const fmtTime = (iso, tz) => new Date(iso).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: tz }) + (tz === "UTC" ? " UTC" : "");
const dayKey = (d) => d.toISOString().slice(0, 10);

// ---- signals ----
export function buildSignals(odds, now, tz = "UTC") {
  const end = new Date(now); end.setUTCDate(end.getUTCDate() + 2); end.setUTCHours(0, 0, 0, 0);   // today and tomorrow
  const events = ((odds && odds.sports && odds.sports.football) || [])
    .filter((e) => new Date(e.commence) > now && new Date(e.commence) < end);
  const day = dayKey(now), items = [], lines = [];
  const e = (label) => ({ label });
  for (const band of [1.2, 1.4]) {
    const cands = P.betsInBand(events, band), seen = new Set(), picks = [];
    for (const c of cands) { const k = P.gameKey(c.e); if (seen.has(k)) continue; seen.add(k); picks.push(c); if (picks.length === 3) break; }
    if (!picks.length) continue;
    lines.push(`<b>Near ${band.toFixed(2)}</b>`);
    picks.forEach((c, i) => {
      items.push({ id: `${day}-s${band}-${i + 1}`, kind: "single", odds: c.price, legs: [c.sel] });
      lines.push(`${i + 1}. <b>${esc(c.sel.label)}</b> · ${c.price.toFixed(2)} (about ${Math.round(100 / c.price)}%)`,
        `    ${esc(c.e.home)} v ${esc(c.e.away)} · ${fmtTime(c.e.commence, tz)}${LEAGUES[c.e.sportKey] ? " · " + LEAGUES[c.e.sportKey] : ""}`);
    });
    lines.push("");
  }
  const pkg = P.buildPackage(P.betsInBand(events, 1.2), 3);
  if (pkg) {
    const o = P.combined(pkg);
    items.push({ id: `${day}-pkg-1`, kind: "package", odds: o, legs: pkg.map((c) => c.sel) });
    lines.push(`<b>Package · ${pkg.length} games · odds ${o.toFixed(2)}</b> (about ${P.chance(pkg)}% to win)`);
    pkg.forEach((c) => lines.push(`• ${esc(c.sel.label)} · ${c.price.toFixed(2)} (${esc(c.e.home)} v ${esc(c.e.away)}, ${fmtTime(c.e.commence, tz)})`));
    lines.push("All games must win.", "");
  }
  if (!items.length) return null;
  return { items, text: [`⚽ <b>Matchday picks · ${new Date(now).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz })}</b>`, "", ...lines, `<i>${DISCLAIMER}</i>`].join("\n") };
}

// ---- results ----
const gameOf = (leg, matches) => T.findMatch(leg.match, matches, leg.kickoff);
// "won" | "lost" | null (still waiting). A package loses as soon as one game misses.
export function settle(sig, matches) {
  const rs = sig.legs.map((l) => legResult(l, gameOf(l, matches)));
  if (rs.some((r) => r === false)) return "lost";
  if (rs.every((r) => r === true)) return "won";
  return null;
}
const scoreOf = (m) => m && m.homeScore != null && m.awayScore != null ? `${m.homeScore}-${m.awayScore}` : "";

export function buildResults(decided, tally, matches) {
  const lines = ["📊 <b>Results</b>", ""];
  for (const { sig, result } of decided) {
    const icon = result === "won" ? "✅" : result === "void" ? "➖" : "❌";
    if (sig.kind === "single") {
      const m = gameOf(sig.legs[0], matches);
      lines.push(`${icon} <b>${esc(sig.legs[0].label)}</b> · ${sig.odds.toFixed(2)}${m ? ` · ${esc(m.home)} ${scoreOf(m)} ${esc(m.away)}` : ""}${result === "void" ? " · no result found, not counted" : ""}`);
    } else {
      lines.push(`${icon} <b>Package · ${sig.legs.length} games · ${sig.odds.toFixed(2)}</b>${result === "void" ? " · no result found, not counted" : ""}`);
      sig.legs.forEach((l) => {
        const m = gameOf(l, matches), r = legResult(l, m);
        lines.push(`    ${r === true ? "✅" : r === false ? "❌" : "⏳"} ${esc(l.label)}${m && scoreOf(m) ? ` (${scoreOf(m)})` : ""}`);
      });
    }
  }
  lines.push("", `Record since the channel started: <b>${tally.won} won · ${tally.lost} lost</b>`);
  return lines.join("\n");
}

// One pass. `send(text)` returns the Telegram message id. Returns { state, sent } and never mutates the input.
export async function run({ odds, matches, state, now, tz = "UTC", signalHour = 7, send }) {
  const st = JSON.parse(JSON.stringify(state || emptyState()));
  const sent = [];
  const out = async (text) => { const id = await send(text); sent.push(text); return id; };
  try {
  if (!st.hello) {
    await out("⚽ <b>Matchday signals are on.</b>\nYou will get the day's picks once a day, and a results message when the games end.");
    st.hello = true;
  }

  // results first, so a morning with old games settles before the new picks
  const decided = [];
  for (const sig of Object.values(st.signals)) {
    if (sig.result) continue;
    let r = settle(sig, matches);
    if (!r && now - new Date(sig.legs.map((l) => l.kickoff).sort().pop()) > 3 * 86400000) r = "void";   // never found: stop waiting
    if (r) decided.push({ sig, result: r });
  }
  if (decided.length) {
    const tally = { ...st.tally };
    for (const d of decided) { if (d.result === "won") tally.won++; else if (d.result === "lost") tally.lost++; }
    await out(buildResults(decided, tally, matches));
    st.tally = tally;
    decided.forEach((d) => { d.sig.result = d.result; });
  }

  // one picks message a day, once the morning is here and the prices are fresh
  const fresh = odds && odds.updatedAt && now - new Date(odds.updatedAt) < 24 * 3600000;
  if (fresh && st.lastSignalDay !== dayKey(now) && now.getUTCHours() >= signalHour) {
    const sig = buildSignals(odds, now, tz);
    if (sig) {
      const msgId = await out(sig.text);
      sig.items.forEach((it) => { st.signals[it.id] = { ...it, sent: now.toISOString(), msgId, result: null }; });
      st.lastSignalDay = dayKey(now);
    }
  }
  } catch (e) { return { state: st, sent, error: e }; }   // keep what did go out, so nothing is sent twice
  // forget decided signals older than two weeks so the file stays small
  for (const [k, s] of Object.entries(st.signals)) if (s.result && now - new Date(s.sent) > 14 * 86400000) delete st.signals[k];
  return { state: st, sent };
}

async function main() {
  const dry = process.argv.includes("--dry");
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!dry && (!token || !chat)) { console.log("Telegram is not set up yet (no TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID). Nothing sent."); return; }
  const read = (f, dflt) => { try { return JSON.parse(readFileSync(new URL("../" + f, import.meta.url), "utf8")); } catch { return dflt; } };
  const odds = read("odds.json", null), live = read("live.json", { matches: [] });
  const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : emptyState();
  let n = 0;
  const send = async (text) => {
    if (dry) { console.log("---- would send ----\n" + text + "\n"); return ++n; }
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.ok) throw new Error(`Telegram refused the message (${res.status}): ${j.description || "no reason given"}`);
    return j.result.message_id;
  };
  const tz = process.env.TELEGRAM_TZ || "UTC", signalHour = +(process.env.SIGNAL_HOUR_UTC || 7);
  const result = await run({ odds, matches: live.matches || [], state, now: new Date(), tz, signalHour, send });
  if (!dry) writeFileSync(STATE_FILE, JSON.stringify(result.state, null, 1) + "\n");
  console.log(dry ? `dry run: ${result.sent.length} message(s)` : `sent ${result.sent.length} message(s)`);
  if (result.error) { console.error(result.error.message); process.exitCode = 1; }   // what failed is tried again next run
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
