import test from "node:test";
import assert from "node:assert/strict";
import "../lib/teams.js";
const T = globalThis.Teams, at = "2026-12-20T15:00:00Z";
const m = (extra) => ({ home: "Celta", away: "Atleti", utcDate: at, ...extra });

test("a real final score beats an AI guess and a stale running score", () => {
  const guess = m({ guess: true, status: "FINISHED", homeScore: 0, awayScore: 3 }), stale = m({ status: "IN_PLAY", homeScore: 0, awayScore: 0 }), real = m({ home: "Celta Vigo", away: "Atlético Madrid", status: "FINISHED", homeScore: 2, awayScore: 1 });
  assert.equal(T.findMatch("Celta vs Atleti", [guess, stale, real], at), real);
  const timed = m({ status: "IN_PLAY", minute: "63'" });
  assert.equal(T.findMatch("Celta vs Atleti", [guess, stale, timed], at), timed);
});

test("short club names from the price feed are the same clubs as on the score feed", () => {
  for (const [a, b] of [["Bremen", "Werder Bremen"], ["Dortmund", "Borussia Dortmund"], ["Barça", "Barcelona"], ["SC Paderborn", "SC Paderborn 07"], ["M'gladbach", "Borussia Mönchengladbach"], ["Brighton Hove", "Brighton & Hove Albion"]]) assert.equal(T.key(a), T.key(b), a);
});
