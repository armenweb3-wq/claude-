import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAnalysis } from "../scripts/analysis-core.mjs";
import "../lib/analysis.js";

const A = globalThis.Analysis;
const names = ["Top FC", "Second FC", "Third FC", "Fourth FC", "Fifth FC", "Mid FC", "Mid2 FC", "Mid3 FC", "Mid4 FC", "Mid5 FC", "Low FC", "Low2 FC", "Bottom FC"];
const table = names.map((n, i) => ({ position: i + 1, team: { id: i + 1, name: n, shortName: n.replace(" FC", "") }, playedGames: 20, points: 50 - i * 4, goalDifference: 20 - i * 3 }));
const game = (id, h, a, hs, as, day) => ({ status: "FINISHED", utcDate: `2026-12-${String(day).padStart(2, "0")}T15:00:00Z`, homeTeam: { id: h }, awayTeam: { id: a }, score: { fullTime: { home: hs, away: as } } });
// Top wins five straight 2-0; Bottom loses five straight 0-2
const games = [1, 2, 3, 4, 5].flatMap((d) => [game(100 + d, 1, 20 + d, 2, 0, d), game(200 + d, 30 + d, 13, 2, 0, d)]);
const data = buildAnalysis({ standings: { PL: table }, finished: { PL: games } }, new Date("2026-12-17T00:00:00Z"));
const ev = { home: "Top FC", away: "Bottom FC" };

test("builds each team's table place and last five results", () => {
  const top = A.find(data, "Top FC"), bottom = A.find(data, "Bottom FC");
  assert.equal(top.position, 1); assert.equal(top.form.join(""), "WWWWW"); assert.equal(top.formPts, 15);
  assert.equal(bottom.form.join(""), "LLLLL"); assert.equal(bottom.gapg, 2);
  assert.equal(bottom.of, 13);
});

test("a strong side on a winning run against a weak one reads Good", () => {
  const r = A.assess({ type: "team_win", team: "Top FC" }, ev, data);
  assert.equal(r.level, "good"); assert.match(r.notes.join(" "), /title race/);
});

test("backing the side on a bad run reads Risky, and says why", () => {
  const r = A.assess({ type: "team_win", team: "Bottom FC" }, ev, data);
  assert.equal(r.level, "risky"); assert.match(r.notes.join(" "), /poor run/);
});

test("goals bets compare the line with recent goals", () => {
  const over = A.assess({ type: "over_goals", line: 1 }, ev, data), under = A.assess({ type: "under_goals", line: 1 }, ev, data);
  assert.equal(over.level, "good"); assert.equal(under.level, "risky");
});

test("a draw is always Risky; unknown teams or markets say nothing", () => {
  assert.equal(A.assess({ type: "draw" }, ev, data).level, "risky");
  assert.equal(A.assess({ type: "team_win", team: "Nobody" }, { home: "Nobody", away: "Top FC" }, data), null);
  assert.equal(A.assess({ type: "btts" }, ev, data), null);
  assert.equal(A.assess({ type: "team_win", team: "Top FC" }, ev, null), null);
});

test("a club's own league beats its Champions League record", () => {
  const cl = [{ position: 30, team: { id: 1, name: "Top FC", shortName: "Top" }, playedGames: 6, points: 3, goalDifference: -4 }];
  const both = buildAnalysis({ standings: { PL: table, CL: cl }, finished: {} }, new Date());
  assert.equal(A.find(both, "Top FC").position, 1);
});
