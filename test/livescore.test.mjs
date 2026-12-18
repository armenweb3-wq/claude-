import test from "node:test";
import assert from "node:assert/strict";
await import("../lib/livescore.js");
const { Live } = globalThis;

const ev = (name, state, h, a) => ({ date: "2026-12-18T17:30Z", status: { displayClock: "23'", type: { name, state } },
  competitions: [{ competitors: [{ homeAway: "home", score: h, team: { displayName: "Lazio<x>", logo: "javascript:1" } }, { homeAway: "away", score: a, team: { displayName: "Roma", logo: "https://a.espncdn.com/i/teamlogos/soccer/500/112.png" } }] }] });

test("live and full time are read; extra time never settles a bet", () => {
  const out = Live.parse({ events: [ev("STATUS_FIRST_HALF", "in", "1", "0"), ev("STATUS_FULL_TIME", "post", "2", "2"), ev("STATUS_FINAL_AET", "post", "2", "1"), ev("STATUS_SCHEDULED", "pre", "0", "0")] });
  assert.deepEqual(out.map((m) => m.status), ["IN_PLAY", "FINISHED"]);
  assert.equal(out[0].homeScore, 1); assert.equal(out[0].homeLogo, ""); assert.ok(!out[0].home.includes("<"));
});

test("an alert comes only when something changes", () => {
  assert.equal(Live.news(undefined, { score: "1-0", state: "live" }), null);
  assert.equal(Live.news({ score: "0-0", state: "live" }, { score: "1-0", state: "live" }), "goal");
  assert.equal(Live.news({ score: "1-0", state: "live" }, { score: "1-0", state: "hit" }), "won");
  assert.equal(Live.news({ score: "1-0", state: "hit" }, { score: "1-0", state: "hit" }), null);
});
