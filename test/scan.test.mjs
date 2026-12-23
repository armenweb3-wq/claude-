import { test } from "node:test";
import assert from "node:assert";
await import("../lib/scan.js");
const { Scan } = globalThis;

test("a checked slip becomes a bet the app can settle; markup is removed; an unclear pick is left to the person", () => {
  const b = Scan.toBet({ stake: "20", odds: "2.1", currency: "EUR", games: [
    { home: "Lazio", away: "<img>", pick: "Lazio to win", type: "team_win", team: "Lazio", kickoff: "2026-12-19T15:00:00Z" },
    { home: "A", away: "B", pick: "Over", type: "over_goals", line: null },
  ] }, new Date("2026-12-18T12:00:00Z"));
  assert.equal(b.stake, 20); assert.equal(b.odds, 2.1); assert.equal(b.package, true);
  assert.equal(b.selections[0].match, "Lazio vs img"); assert.equal(b.selections[0].type, "team_win");
  assert.equal(b.selections[1].type, "other");
  assert.ok(!/[<>]/.test(JSON.stringify(b)));
});

test("the reader is asked for a fixed shape, and its refusals are said plainly", async () => {
  const body = JSON.parse(Scan.request("k", "abc", "2026-12-18").body);
  assert.equal(body.output_config.format.type, "json_schema");
  const answer = (ok, status, j) => async () => ({ ok, status, json: async () => j });
  await assert.rejects(Scan.read("k", "a", "d", answer(false, 401, { error: {} })), /key was not accepted/);
  await assert.rejects(Scan.read("k", "a", "d", answer(true, 200, { stop_reason: "refusal", content: [] })), /couldn't finish/);
  await assert.rejects(Scan.read("k", "a", "d", answer(true, 200, { stop_reason: "end_turn", content: [{ type: "text", text: '{"is_slip":false,"games":[]}' }] })), /betting slip/);
});

test("a placed bet is analysed game by game; unsafe text and links are removed", async () => {
  const bet = { odds: 2, selections: [{ match: "Lazio vs Roma", label: "Lazio to win" }, { match: "A vs B", label: "Draw" }] };
  const answer = (j) => async () => ({ ok: true, status: 200, json: async () => j });
  const text = 'Found it. {"games":[{"n":1,"verdict":"doubt","for":"<b>home</b>","against":"injuries","source":"javascript:x"}],"overall":"Risky."}';
  const out = await Scan.analyse("k", bet, new Date("2026-12-18T12:00:00Z"), answer({ stop_reason: "end_turn", content: [{ type: "text", text }] }));
  assert.equal(out.games[0].verdict, "doubt"); assert.equal(out.games[1], null); assert.equal(out.games[0].source, "");
  assert.ok(!/[<>]/.test(out.games[0].for));
  await assert.rejects(Scan.analyse("k", bet, new Date(), answer({ stop_reason: "refusal", content: [] })), /didn't finish/);
});

test("only a finished game gives a score, and money is never added across currencies", async () => {
  const bet = { date: "2026-12-18", selections: [{ match: "A vs B", label: "x" }, { match: "C vs D", label: "y" }] };
  const text = '{"games":[{"n":1,"finished":true,"home":2,"away":1,"pick":"won","source":"https://e.com"},{"n":2,"finished":false,"home":0,"away":0}]}';
  const out = await Scan.results("k", bet, new Date(), async () => ({ ok: true, json: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text }] }) }));
  assert.equal(out[0].home, 2); assert.equal(out[1], null);
  const t = Scan.totals([{ result: "won", bet: { stake: 10, odds: 2.5, currency: "EUR" } }, { result: "lost", bet: { stake: 5, odds: 2, currency: "USD" } }, { result: "pending", bet: {} }]);
  assert.deepEqual(t, { won: 1, lost: 1, running: 1, money: { EUR: 15, USD: -5 } });
});

test("the AI is given what the app already knows about each team", () => {
  const data = { analysis: { teams: { 1: { name: "Club Brugge KV", short: "Club Brugge", position: 1, of: 16, form: ["W", "W", "D"], gfpg: 2.1, gapg: 0.8 } } }, news: { games: [{ home: { name: "Club Brugge KV", out: [{ name: "A. Out", doubt: false, key: true }], rested: [] }, away: { name: "Charleroi", out: [], rested: [] } }] } };
  const text = Scan.factsFor({ selections: [{ match: "Club Brugge vs Charleroi" }] }, data);
  assert.match(text, /place 1 of 16/); assert.match(text, /A\. Out \(key player\)/);
});
