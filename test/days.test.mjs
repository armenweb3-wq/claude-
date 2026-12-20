import test from "node:test";
import assert from "node:assert/strict";
import "../lib/teams.js";
import "../lib/days.js";

test("the same pick from Telegram and a run is one card with its result", () => {
  const leg = { type: "over_goals", line: 1.5, label: "Over 1.5", match: "A vs B", kickoff: "2026-12-20T17:00:00Z" };
  const list = globalThis.Days.collect({ signals: { x: { legs: [leg], odds: 1.2, result: null } } },
    [["AI run", { history: [{ bets: [{ match: "A vs B", kickoff: leg.kickoff, selections: [{ type: "over_goals", line: 1.5 }], odds: 1.4, result: "lost" }] }], bets: [] }]]);
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].result, list[0].from, list[0].legs[0].bet], ["lost", ["Telegram", "AI run"], "2 or more goals"]);
});
