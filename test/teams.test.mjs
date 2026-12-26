import test from "node:test";
import assert from "node:assert/strict";
import { betResult } from "../lib/engine.mjs";

const { findMatch, side, key } = globalThis.Teams;
const m = (home, homeFull, away, awayFull, hs = 2, as = 0) =>
  ({ home, homeFull, away, awayFull, homeScore: hs, awayScore: as, status: "FINISHED", utcDate: "2026-12-19T15:00:00Z" });

test("odds-feed names find the results-feed match", () => {
  const pairs = [
    ["Inter Milan vs AC Milan", m("Inter", "FC Internazionale Milano", "Milan", "AC Milan")],
    ["Atlético Madrid vs Athletic Bilbao", m("Atleti", "Club Atlético de Madrid", "Athletic", "Athletic Club")],
    ["Brighton and Hove Albion vs Wolverhampton Wanderers", m("Brighton Hove", "Brighton & Hove Albion FC", "Wolves", "Wolverhampton Wanderers FC")],
    ["Bayern Munich vs FSV Mainz 05", m("Bayern", "FC Bayern München", "Mainz", "1. FSV Mainz 05")],
    ["Paris Saint Germain vs Sporting Lisbon", m("PSG", "Paris Saint-Germain FC", "Sporting CP", "Sporting Clube de Portugal")],
  ];
  for (const [bet, match] of pairs) assert.equal(findMatch(bet, [match], match.utcDate), match, bet);
});

test("similar clubs are never mixed up", () => {
  assert.notEqual(key("Inter Milan"), key("AC Milan"));
  assert.notEqual(key("Manchester United"), key("Manchester City"));
  assert.notEqual(key("Real Madrid"), key("Atlético Madrid"));
  const derby = m("Milan", "AC Milan", "Inter", "FC Internazionale Milano", 0, 1);
  assert.equal(side(derby, "Inter Milan"), "away");
  assert.equal(betResult([{ type: "team_win", team: "Inter Milan" }], derby), "won");
  assert.equal(betResult([{ type: "team_win", team: "AC Milan" }], derby), "lost");
});

test("unknown names and other dates stay unsettled", () => {
  const match = m("Arsenal", "Arsenal FC", "Chelsea", "Chelsea FC");
  assert.equal(findMatch("France vs TBD", [match]), null);
  assert.equal(findMatch("Arsenal vs Liverpool", [match]), null);
  assert.equal(findMatch("Arsenal vs Chelsea", [match], "2027-03-01T15:00:00Z"), null);
});

test("Asteras Tripolis on a slip is Asteras Tripoli in the results", () => {
  const m = [{ home: "Asteras Tripoli", away: "PAOK", homeFull: "Asteras Tripoli", awayFull: "PAOK", status: "FINISHED", homeScore: 1, awayScore: 0, utcDate: "2026-12-19T17:30:00Z" }];
  assert.ok(globalThis.Teams.findMatch("Asteras Tripolis vs PAOK", m, "2026-12-19T17:30:00Z"));
});

test("Belgian names: ESPN's long form matches the short form on a slip", async () => {
  await import("../lib/teams.js");
  const T = globalThis.Teams;
  const m = (home, away) => ({ home, away, homeFull: home, awayFull: away, utcDate: "2026-12-26T12:30:00Z" });
  assert.ok(T.findMatch("Club Brugge vs Charleroi", [m("Club Brugge", "Royal Charleroi SC")], "2026-12-26T12:30:00Z"));
  assert.ok(T.findMatch("Cercle Brugge vs Kortrijk", [m("Cercle Brugge KSV", "KV Kortrijk")], "2026-12-26T15:00:00Z"));
  assert.ok(T.findMatch("Westerlo vs OH Leuven", [m("KVC Westerlo", "Oud-Heverlee Leuven")], "2026-12-26T17:15:00Z"));
  assert.ok(T.findMatch("Union SG vs Standard Liege", [m("Union St.-Gilloise", "Standard Liege")], "2026-12-26T19:45:00Z"));
  // Club Brugge and Cercle Brugge are different clubs
  assert.equal(T.findMatch("Club Brugge vs Charleroi", [m("Cercle Brugge KSV", "Royal Charleroi SC")], "2026-12-26T12:30:00Z"), null);
});
