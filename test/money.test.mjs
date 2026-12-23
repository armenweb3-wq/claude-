import test from "node:test";
import assert from "node:assert/strict";
import "../lib/money.js";

test("money counts decided bets only, and winning often can still lose", () => {
  const b = (result, odds = 1.2) => ({ stake: 10, odds, result });
  const s = globalThis.Money.sum([b("won"), b("won"), b("won"), b("won"), b("lost"), b("pending"), b("void")]);
  assert.deepEqual([s.n, s.won, s.lost, s.waiting, s.in, s.back, s.rate, s.need], [5, 4, 1, 1, 50, 48, 80, 83]);
  assert.ok(s.net < 0);
});

test("a lost compounding run costs its start, not every re-bet stake", () => {
  const t = { startingBankroll: 500, history: [{ bets: [{ stake: 500, odds: 1.4, result: "won" }, { stake: 700, odds: 1.4, result: "lost" }] }], bets: [{ stake: 500, odds: 1.4, result: "won", returnAmount: 700 }] };
  const r = globalThis.Money.run(t);
  assert.deepEqual([r.runs, r.lost, r.bank, Math.round(r.net)], [2, 1, 700, -300]);
});

test("the AI's verdicts are scored by how the games ended", () => {
  const v = globalThis.Money.verdicts([{ verdict: "good", state: "hit" }, { verdict: "good", state: "miss" }, { verdict: "bad", state: "miss" }]);
  assert.deepEqual(v.kinds.map((k) => [k.k, k.n, k.hit, k.rate]), [["good", 2, 1, 50], ["doubt", 0, 0, 0], ["bad", 1, 0, 0]]);
  assert.match(v.html, /Only 3 games/);
});
