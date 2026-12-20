import test from "node:test";
import assert from "node:assert/strict";
import "../lib/match.js";

const data = { header: { competitions: [{ status: { displayClock: "63'", type: { state: "in", name: "STATUS_SECOND_HALF" } }, competitors: [
  { homeAway: "home", score: "1", team: { id: "1", displayName: "Home <b>" } }, { homeAway: "away", score: "0", team: { id: "2", displayName: "Away" } }] }] },
  keyEvents: [{ type: { type: "kickoff" } }, { type: { type: "goal" }, clock: { displayValue: "12'" }, team: { id: "1" }, participants: [{ athlete: { displayName: "A" } }] },
    { type: { type: "yellow-card" }, clock: { displayValue: "40'" }, team: { id: "2" }, participants: [{ athlete: { displayName: "B" } }] }] };

test("the match screen reads minute, score and events, newest first", () => {
  const m = globalThis.Match.parse(data);
  assert.equal(m.now, "Live 63'");
  assert.equal(m.home.name, "Home b");
  assert.deepEqual(m.events.map((e) => [e.icon, e.at, e.home, e.who]), [["🟨", "40'", false, "B"], ["⚽", "12'", true, "A"]]);
  assert.deepEqual(m.stats, []);
  assert.equal(globalThis.Match.parse({}), null);
});
