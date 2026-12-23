import test from "node:test";
import assert from "node:assert/strict";
import { logHistory } from "../scripts/history.mjs";
import "../lib/learn.js";

const now = new Date("2026-12-24T10:00:00Z");
const ev = (id, h, a, hrs, o = [1.5, 4, 6]) => ({ id, sportKey: "soccer_epl", home: h, away: a, commence: new Date(now.getTime() + hrs * 3600000).toISOString(),
  best: { [h]: { price: o[0] }, Draw: { price: o[1] }, [a]: { price: o[2] } }, totals: { "2.5": { over: { price: 1.9 }, under: { price: 1.95 } } } });
const odds = (...e) => ({ sports: { football: e } });
const analysis = { teams: { 1: { name: "Alpha FC", short: "Alpha", domestic: true, position: 2, formPts: 10, gfpg: 2, gapg: 1 }, 2: { name: "Beta FC", short: "Beta", domestic: true, position: 9, formPts: 4, gfpg: 1, gapg: 1.5 } } };
const news = { games: [{ home: { name: "Alpha FC", out: [{ name: "K", key: true, doubt: false }], rested: [] }, away: { name: "Beta FC", out: [], rested: [] } }] };

test("a game within two days is remembered with its prices, table and missing players", () => {
  const rows = logHistory([], { odds: odds(ev("a", "Alpha FC", "Beta FC", 5), ev("far", "X FC", "Y FC", 100)), analysis, news, matches: [], now });
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].o, rows[0].f.slice(0, 2), rows[0].x[0]], [[1.5, 4, 6], [2, 10], 1]);
});

test("the result is added after the game and a started game is never changed", () => {
  let rows = logHistory([], { odds: odds(ev("a", "Alpha FC", "Beta FC", 5)), analysis, news, matches: [], now });
  const later = new Date(now.getTime() + 9 * 3600000);
  const finished = [{ home: "Alpha FC", away: "Beta FC", homeFull: "Alpha FC", awayFull: "Beta FC", status: "FINISHED", homeScore: 2, awayScore: 0, utcDate: rows[0].k }];
  rows = logHistory(rows, { odds: odds(ev("a", "Alpha FC", "Beta FC", -4, [9, 9, 9])), analysis, news, matches: finished, now: later });
  assert.deepEqual(rows[0].r, [2, 0]);
  assert.deepEqual(rows[0].o, [1.5, 4, 6], "prices after kick-off are ignored");
});

test("the report compares the price with what happened", () => {
  const rows = [];
  for (let i = 0; i < 10; i++) rows.push({ i: "g" + i, k: "2026-12-01T12:00:00Z", o: [1.5, 4, 6], t: [1.9, 1.95], x: [0, 0, 0, 0], r: i < 8 ? [2, 0] : [0, 1] });
  const r = globalThis.Learn.report(rows);
  assert.equal(r.games, 10);
  const b = r.fav.find((x) => x.n === 10);
  assert.ok(b && Math.abs(b.actual - 0.8) < 1e-9);
  assert.match(globalThis.Learn.view(rows), /Too few to trust/);
});

test("the AI's morning verdict is kept with the game and scored once the game is over", () => {
  const sel = { match: "Alpha FC vs Beta FC", label: "Alpha FC to win", type: "team_win", team: "Alpha FC", kickoff: new Date(now.getTime() + 5 * 3600000).toISOString() };
  const checks = { games: { [globalThis.Check.keyOf("Alpha FC", "Beta FC", sel.kickoff)]: { kickoff: sel.kickoff, picks: { [sel.label]: { sel, morning: { verdict: "keep" } } } } } };
  let rows = logHistory([], { odds: odds(ev("a", "Alpha FC", "Beta FC", 5)), analysis, news, matches: [], checks, now });
  assert.equal(rows[0].v[0].v, "keep");
  const finished = [{ home: "Alpha FC", away: "Beta FC", homeFull: "Alpha FC", awayFull: "Beta FC", status: "FINISHED", homeScore: 1, awayScore: 0, utcDate: rows[0].k }];
  rows = logHistory(rows, { odds: odds(), analysis, news, matches: finished, checks: { games: {} }, now: new Date(now.getTime() + 9 * 3600000) });
  assert.equal(rows[0].v[0].w, true);
  assert.match(globalThis.Learn.view(rows), /Kept: the pick won <b>100%/);
});
