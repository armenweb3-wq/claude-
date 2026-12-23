/*
 * The bot's memory: one short row for every game it has seen prices for (prices, table, form, who is out),
 * and the real result once the game is over. It is what lets the app learn which signals really matter.
 * Rows live in telegram-state.json (history), so no workflow has to change. Pure: returns what to store.
 */
import "../lib/teams.js";
import "../lib/news.js";
import "../lib/check.js";
import { legResult } from "../lib/engine.mjs";

const T = globalThis.Teams, N = globalThis.News;
const MAX_ROWS = 2500, LOOK_AHEAD = 48 * 3600000;

export function logHistory(old, { odds, analysis, news, matches, checks, now }) {
  const rows = (old || []).map((r) => ({ ...r }));
  const byId = new Map(rows.map((r) => [r.i, r]));
  const team = (name) => { const k = T.key(name); return Object.values((analysis && analysis.teams) || {}).find((t) => t.domestic && [t.name, t.short].some((n) => n && T.key(n) === k)); };
  const form = (t) => (t ? [t.position || 0, t.formPts == null ? -1 : t.formPts, t.gfpg == null ? -1 : t.gfpg, t.gapg == null ? -1 : t.gapg] : [0, -1, -1, -1]);
  const outs = (name) => { for (const g of (news && news.games) || []) { const s = ["home", "away"].find((w) => g[w] && N.same(g[w].name, name)); if (s) return [g[s].out.filter((p) => !p.doubt && p.key).length, g[s].rested.length]; } return [-1, -1]; };

  for (const e of (odds && odds.sports && odds.sports.football) || []) {
    const start = new Date(e.commence).getTime();
    if (start <= now.getTime()) continue;   // a game that has begun is never logged or changed: its prices are no longer pre-game
    if (!byId.has(e.id) && start - now.getTime() > LOOK_AHEAD) continue;
    const price = (k) => (e.best && e.best[k] && e.best[k].price) || 0;
    const tot = e.totals && e.totals["2.5"];
    const h = team(e.home), a = team(e.away), oh = outs(e.home), oa = outs(e.away);
    const row = byId.get(e.id) || (() => { const r = { i: e.id }; rows.push(r); byId.set(e.id, r); return r; })();
    Object.assign(row, { k: e.commence, l: e.sportKey, h: e.home, a: e.away, o: [price(e.home), price("Draw"), price(e.away)],
      t: tot ? [tot.over.price, tot.under.price] : [0, 0], f: [...form(h), ...form(a)], x: [oh[0], oa[0], oh[1], oa[1]] });
  }
  // the AI's morning and last checks of the game's picks, kept for good (the check file forgets them after three days)
  for (const r of rows) {
    const g = checks && checks.games && checks.games[globalThis.Check.keyOf(r.h, r.a, r.k)];
    if (!g || r.r) continue;
    r.v = Object.values(g.picks).filter((p) => p.morning).map((p) => ({ l: p.sel.label, ty: p.sel.type, te: p.sel.team || "", li: p.sel.line == null ? 0 : p.sel.line, v: p.morning.verdict, f: p.final ? p.final.verdict : "" }));
  }
  for (const r of rows) {
    if (r.r || now.getTime() < new Date(r.k).getTime() + 3 * 3600000) continue;
    const m = T.findMatch(r.h + " vs " + r.a, matches || [], r.k);
    if (m && m.status === "FINISHED" && m.homeScore != null && m.awayScore != null) {
      r.r = [m.homeScore, m.awayScore];
      for (const x of r.v || []) { const w = legResult({ type: x.ty, team: x.te, line: x.li }, m); if (w !== null) x.w = w; }   // did the checked pick win
    }
  }
  const keep = rows.filter((r) => now.getTime() - new Date(r.k).getTime() < 400 * 86400000 && (r.r || now.getTime() - new Date(r.k).getTime() < 5 * 86400000));   // an unresolved game is dropped after five days
  keep.sort((x, y) => new Date(x.k) - new Date(y.k));
  return keep.slice(-MAX_ROWS);
}
