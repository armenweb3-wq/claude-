/*
 * The AI package run: a compounding run that plays 2 to 3 games TOGETHER each round, like the single-bet runs
 * but with a package. One bet at a time, the whole bank on it, until 10 wins or one loss (then a fresh run).
 * Its state lives inside telegram-state.json (the job already saves that file), and every placing and result
 * is also posted to Telegram. Games are chosen the way the morning picks are: priced near 1.20, best-looking first.
 */
import { legResult } from "../lib/engine.mjs";
import "../lib/picks.js";
import "../lib/analysis.js";
import "../lib/news.js";

const P = globalThis.Picks, T = globalThis.Teams, A = globalThis.Analysis;
const round2 = (n) => Math.round(n * 100) / 100;
const usd = (n) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const plain = (sel) => sel.type === "over_goals" ? `${Math.ceil(sel.line)} or more goals in the game` : sel.type === "under_goals" ? `${Math.floor(sel.line)} or fewer goals in the game` : sel.label;
export const START = 100, TARGET = 10;
export const emptyRun = () => ({ start: START, target: TARGET, run: 1, bets: [], history: [] });

export function bankOf(run) {
  let bank = run.start;
  for (const b of run.bets) { if (b.result === "won") bank = b.returnAmount; else if (b.result === "lost") bank = 0; }
  return round2(bank);
}
export const winsOf = (run) => run.bets.filter((b) => b.result === "won").length;

// "won" | "lost" | null: a package loses as soon as one game misses
export function settleBet(bet, matches) {
  const rs = bet.selections.map((l) => legResult(l, T.findMatch(l.match, matches, l.kickoff)));
  if (rs.some((r) => r === false)) return "lost";
  if (rs.every((r) => r === true)) return "won";
  return null;
}

export async function advancePackageRun(st, { odds, matches, analysis, news = null, now, tz = "UTC", out }) {
  const run = st.packageRun = st.packageRun || emptyRun();
  const pending = run.bets.find((b) => b.result === "pending");
  if (pending) {
    let r = settleBet(pending, matches);
    if (!r && now - new Date(pending.kickoff) > 3 * 86400000) r = "void";   // never found: give the stake back
    if (!r) return;
    pending.result = r;
    pending.returnAmount = r === "won" ? round2(pending.stake * pending.odds) : r === "void" ? pending.stake : 0;
    pending.settled = now.toISOString();
    const wins = winsOf(run), done = r === "lost" || wins >= run.target;
    const head = r === "won" ? `✅ <b>WON</b> · AI run, bet ${pending.leg}` : r === "void" ? `➖ <b>No result found</b> · bet ${pending.leg}, stake back` : `❌ <b>LOST</b> · AI run, bet ${pending.leg}`;
    const lines = [head, ...pending.selections.map((l) => `${legResult(l, T.findMatch(l.match, matches)) === true ? "✅" : legResult(l, T.findMatch(l.match, matches)) === false ? "❌" : "⏳"} ${esc(plain(l))}`)];
    if (r === "won") lines.push("", wins >= run.target ? `🏆 <b>${wins} wins in a row! ${usd(bankOf(run))} from ${usd(run.start)}.</b> A new run starts.` : `You now have <b>${usd(bankOf(run))}</b> (${wins} of ${run.target} wins).`);
    else if (r === "lost") lines.push("", `The run is over at ${wins} win${wins === 1 ? "" : "s"}. A new run starts from ${usd(run.start)}.`);
    await out(lines.join("\n"), pending.msgId);
    if (done) { run.history.push({ run: run.run, wins, bank: bankOf(run), bets: run.bets }); run.history = run.history.slice(-5); run.run++; run.bets = []; }
  }
  const fresh = odds && odds.updatedAt && now - new Date(odds.updatedAt) < 24 * 3600000;
  if (!fresh) return;
  const events = ((odds.sports && odds.sports.football) || []).filter((e) => { const t = new Date(e.commence) - now; return t > 30 * 60000 && t < 60 * 3600000; });
  const used = new Set(run.bets.flatMap((b) => b.selections.map((s) => s.match)));
  const rank = (c) => { const r = analysis ? A.assess(c.sel, c.e, analysis) : null; return r ? (r.level === "good" ? 2 : r.level === "ok" ? 1 : -1) : 0; };
  const pool = (bands) => bands.flatMap((b) => P.betsInBand(events, b)).filter((c) => rank(c) >= 0 && !used.has(c.sel.match) && !(news && globalThis.News.forEvent(news, c.sel, c.e).drop))
    .sort((x, y) => rank(y) - rank(x) || new Date(x.e.commence) - new Date(y.e.commence));
  let pkg = P.buildPackage(pool([1.2]), 3);
  if (!pkg || pkg.length < 2) pkg = P.buildPackage(pool([1.2, 1.4]), 2);   // too few near 1.20: allow the next price band
  if (!pkg || pkg.length < 2) return;
  const bank = bankOf(run), odd = round2(P.combined(pkg)), kickoff = pkg.map((c) => c.sel.kickoff || c.e.commence).sort().pop();
  const bet = { leg: run.bets.length + 1, date: now.toISOString().slice(0, 10), package: true, match: "Package: " + pkg.map((c) => c.e.home + " v " + c.e.away).join(" + "),
    kickoff, selections: pkg.map((c) => c.sel), stake: bank, odds: odd, result: "pending", returnAmount: 0 };
  const when = (iso) => new Date(iso).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: tz }) + (tz === "UTC" ? " UTC" : "");
  const text = [`🚨 <b>NEW SIGNAL!</b>`, "", `🎯 <b>AI run · bet ${bet.leg} of ${run.target}</b>`, `Put <b>${usd(bank)}</b> on these ${pkg.length} games together.`, `Odds <b>${odd.toFixed(2)}</b>. If all ${pkg.length} win you get <b>${usd(bank * odd)}</b>.`, "",
    ...pkg.map((c, i) => `${i + 1}. <b>${esc(plain(c.sel))}</b>\n    ${esc(c.e.home)} v ${esc(c.e.away)} · ${when(c.e.commence)}`),
    "", bet.leg === 1 ? `If one loses, the run ends and starts again from ${usd(run.start)}.` : "If one loses, the run ends."].join("\n");
  bet.msgId = await out(text);
  run.bets.push(bet);
}
