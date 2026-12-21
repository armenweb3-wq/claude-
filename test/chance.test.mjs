import test from "node:test";
import assert from "node:assert/strict";
import "../lib/scan.js";

test("the chance of a whole slip comes from its total odds", () => {
  const c = (o, n) => globalThis.Scan.chance(o, n);
  assert.equal(c(1.25, 1).text, "Chance to win: about 8 in 10 at best");
  assert.equal(c(6, 5).text, "Chance all 5 win: about 1 in 6 at best");
  assert.ok(c(6, 5).low && !c(1.25, 1).low);
  assert.equal(c("", 3), null);
});
