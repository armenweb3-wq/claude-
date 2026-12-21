import test from "node:test";
import assert from "node:assert/strict";
import "../lib/extras.js";
import "../lib/scan.js";
const X = globalThis.Extras;
const stat = (c, y, r) => ({ statistics: [{ name: "wonCorners", displayValue: String(c) }, { name: "yellowCards", displayValue: String(y) }, { name: "redCards", displayValue: String(r) }] });
const report = { boxscore: { teams: [stat(5, 1, 0), stat(4, 2, 1)] },
  keyEvents: [{ type: { type: "goal---header" }, participants: [{ athlete: { displayName: "Erling Haaland" } }] }, { type: { type: "own-goal" }, participants: [{ athlete: { displayName: "Bob Own" } }] }],
  rosters: [{ roster: [{ starter: true, athlete: { displayName: "Erling Haaland" } }, { starter: true, athlete: { displayName: "Phil Foden" } }, { starter: false, athlete: { displayName: "Sat Out" } }] }] };
const m = { status: "FINISHED", facts: X.facts(report) };

test("corners, cards and scorers are settled from the match report", () => {
  const s = (type, extra) => X.settle({ type, ...extra }, m);
  assert.deepEqual([s("corners_over", { line: 8.5 }), s("corners_under", { line: 8.5 }), s("yellows_over", { line: 2.5 }), s("cards_over", { line: 4.5 })], ["hit", "miss", "hit", "miss"]);
  assert.deepEqual([s("scorer", { team: "Haaland" }), s("scorer", { team: "Phil Foden" }), s("scorer", { team: "Sat Out" }), s("scorer", { team: "Bob Own" })], ["hit", "miss", "manual", "manual"]);
  assert.equal(X.settle({ type: "corners_over", line: 8.5 }, { status: "IN_PLAY" }), "pending");
});

test("a scanned corner or scorer pick keeps its line and player", () => {
  const b = globalThis.Scan.toBet({ games: [{ home: "A", away: "B", type: "corners_over", line: "9.5" }, { home: "C", away: "D", type: "scorer", team: "Haaland" }], stake: 1, odds: 2 });
  assert.deepEqual([b.selections[0].line, b.selections[1].team], [9.5, "Haaland"]);
});

test("extra prices: best price, one line each, the likeliest scorers", () => {
  const out = X.prices([{ bookmakers: [{ bets: [{ name: "Corners Over Under", values: [{ value: "Over 8.5", odd: "1.40" }, { value: "Over 9.5", odd: "1.85" }, { value: "Under 9.5", odd: "1.95" }] }, { name: "Anytime Goal Scorer", values: [{ value: "X", odd: "3" }, { value: "Y", odd: "2" }] }] }, { bets: [{ name: "Corners Over Under", values: [{ value: "Over 9.5", odd: "1.90" }] }] }] }]);
  assert.deepEqual(out, [{ title: "Corners", options: [["Over 9.5", 1.9], ["Under 9.5", 1.95]] }, { title: "To score", options: [["Y", 2], ["X", 3]] }]);
});

test("an injured player is not offered as a scorer", () => {
  const game = { home: { out: [{ name: "E. Emegha", doubt: false }] }, away: { out: [{ name: "C. Palmer", doubt: true }] }, more: [{ title: "To score", options: [["Emanuel Emegha", 2.1], ["Cole Palmer", 2.4]] }] };
  assert.deepEqual(X.fit(game)[0].options, [["Cole Palmer", 2.4]]);
});
