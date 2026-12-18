import test from "node:test";
import assert from "node:assert/strict";
import "../lib/teams.js";
import "../lib/news.js";
import { keyPlayers, missingList, restedList, buildNews, due } from "../scripts/team-news.mjs";
import { run, emptyState, buildSignals } from "../scripts/telegram.mjs";

const N = globalThis.News;
const at = "2026-12-18T19:30:00+00:00", now = new Date("2026-12-18T08:00:00Z");
const out = (name, extra = {}) => ({ name, why: "injured", key: true, doubt: false, ...extra });
const news = (homeOut, awayOut = [], extra = {}) => ({ games: [{ kickoff: at, home: { name: "Bayern München", out: homeOut, ...extra }, away: { name: "Werder Bremen", out: awayOut } }] });
const e = { home: "Bayern Munich", away: "Werder Bremen", commence: "2026-12-18T19:30:00Z" };
const win = { type: "team_win", team: "Bayern Munich" }, over = { type: "over_goals", line: 2.5 };

test("two key players out on the backed side drops the pick, one only caps it", () => {
  assert.equal(N.forEvent(news([out("Kane"), out("Musiala")]), win, e).drop, true);
  const one = N.forEvent(news([out("Kane")]), win, e);
  assert.equal(one.drop, false); assert.equal(one.cap, true); assert.match(one.lines[0], /without Kane \(injured\)/);
});
test("doubtful and fringe players are not counted; the other side's absences don't drop a win pick", () => {
  assert.equal(N.forEvent(news([out("A", { doubt: true }), out("B", { key: false })]), win, e).cap, false);
  const away = news([], [out("X"), out("Y")]);
  assert.equal(N.forEvent(away, win, e).drop, false);
  assert.equal(N.forEvent(away, over, e).drop, true, "goals depend on both teams");
});
test("a game the feed does not have is said to be unchecked, never passed as fine", () => {
  assert.equal(N.forEvent(news([]), win, { ...e, away: "Hamburger SV" }).checked, false);
  assert.ok(N.same("Newcastle", "Newcastle United"));
  assert.ok(!N.same("Manchester United", "Manchester City"));
});
test("key players are regular starters and top scorers; rested ones show once the line-up is out", () => {
  const row = (id, lineups, total) => ({ player: { id, name: "p" + id }, statistics: [{ games: { lineups }, goals: { total } }] });
  const keys = keyPlayers([row(1, 10, 0), row(2, 7, 1), row(3, 2, 5), row(4, 2, 0)]);
  assert.deepEqual(keys.map((k) => k.id), [1, 2, 3]);
  const inj = [{ team: { id: 9 }, player: { id: 1, name: "p1", type: "Missing Fixture", reason: "Red Card" } }];
  const miss = missingList(inj, 9, keys);
  assert.equal(miss[0].why, "suspended");
  assert.deepEqual(restedList({ startXI: [{ player: { id: 2 } }] }, keys, miss).map((r) => r.id), [3]);
  assert.deepEqual(restedList(undefined, keys, miss), []);
});
test("the feed is read into games with missing players and a bigger game coming", async () => {
  const get = async (p) => ({ paging: { total: 1 }, response:
    p.startsWith("/fixtures?league=78") ? [{ fixture: { id: 5, date: at }, teams: { home: { id: 1, name: "Bayern München" }, away: { id: 2, name: "Werder Bremen" } } }]
    : p.startsWith("/fixtures?team=1") ? [{ fixture: { date: "2026-12-21T20:00:00Z" }, league: { id: 2 } }]
    : p.startsWith("/injuries") ? [{ team: { id: 1 }, player: { id: 7, name: "Kane", type: "Missing Fixture", reason: "Ankle Injury" } }]
    : p.startsWith("/players?team=1") ? [{ player: { id: 7, name: "Kane" }, statistics: [{ games: { lineups: 12 }, goals: { total: 15 } }] }] : [] });
  const n = await buildNews({ get, now, old: null });
  assert.equal(n.games.length, 1);
  assert.equal(n.games[0].home.out[0].key, true);
  assert.match(n.games[0].home.bigGame, /Champions League game 3 days later/);
  assert.equal(due(n, new Date(now.getTime() + 600000)), false);
  assert.equal(due(n, new Date("2026-12-18T18:30:00Z")), true, "line-up time");
});
const odds = { updatedAt: now.toISOString(), sports: { football: [{ ...e, best: { "Bayern Munich": 1.36 }, totals: {} }] } };
test("a dropped pick is not sent; a pick already sent gets one SIGNAL CHANGED reply", async () => {
  const bad = news([out("Kane"), out("Musiala")]);
  assert.equal(buildSignals(odds, now, "UTC", null, bad).items.length, 0);
  const sent = [], send = async (text, replyTo) => { sent.push({ text, replyTo }); return sent.length; };
  const first = await run({ odds, matches: [], state: { ...emptyState(), hello: true }, now, news: news([]), send });
  assert.match(sent[0].text, /No key players reported missing/);
  const second = await run({ odds, matches: [], state: first.state, now, news: bad, send });
  assert.match(sent[1].text, /SIGNAL CHANGED/); assert.equal(sent[1].replyTo, 1);
  await run({ odds, matches: [], state: second.state, now, news: bad, send });
  assert.equal(sent.length, 2, "warned once");
});

test("the eleven is the official one once out; before that, the last one with the missing replaced by position", async () => {
  const { elevenOf, rosterOf } = await import("../scripts/team-news.mjs");
  const row = (id, lineups, total, position) => ({ player: { id, name: "p" + id }, statistics: [{ games: { lineups, position }, goals: { total } }] });
  const roster = rosterOf([row(1, 10, 0, "Goalkeeper"), row(2, 9, 4, "Attacker"), row(3, 5, 1, "Attacker"), row(4, 0, 0, "Defender")]);
  assert.deepEqual(roster.map((p) => p.pos), ["G", "F", "F"]);
  const last = { formation: "4-4-2", players: [{ id: 1, name: "p1", pos: "G", grid: "1:1" }, { id: 2, name: "p2", pos: "F", grid: "4:1" }] };
  const before = elevenOf(undefined, last, roster, [{ id: 2, doubt: false }]);
  assert.equal(before.confirmed, false);
  assert.deepEqual(before.players.map((p) => [p.id, p.grid]), [[1, "1:1"], [3, "4:1"]]);
  const official = elevenOf({ formation: "3-5-2", startXI: [{ player: { id: 2, name: "p2", pos: "F", grid: "4:1" } }] }, last, roster, []);
  assert.equal(official.confirmed, true); assert.equal(official.players[0].goals, 4);
});
