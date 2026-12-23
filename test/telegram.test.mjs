import { test } from "node:test";
import assert from "node:assert/strict";
import { run, emptyState, buildSignals, settle } from "../scripts/telegram.mjs";

const now = new Date("2026-12-17T08:00:00Z");
const k = (h) => new Date(now.getTime() + h * 3600000).toISOString();
const ev = (h, a, p, o, hrs) => ({ sportKey: "soccer_epl", home: h, away: a, commence: k(hrs), best: { [h]: { price: p }, [a]: { price: 9 }, Draw: { price: 6 } }, totals: { "2.5": { over: { price: o }, under: { price: 2.8 } } } });
const odds = { updatedAt: now.toISOString(), sports: { football: [ev("Alpha FC", "Beta FC", 1.22, 1.41, 5), ev("Gamma FC", "Delta FC", 1.25, 1.45, 7), ev("Eps FC", "Zeta FC", 1.18, 1.4, 9)] } };
const fake = () => { const sent = [], replies = []; return { sent, replies, send: async (t, r) => { sent.push(t); replies.push(r); return sent.length; } }; };
const done = (h, a, hs, as, hrs) => ({ home: h, away: a, homeFull: h, awayFull: a, status: "FINISHED", homeScore: hs, awayScore: as, utcDate: k(hrs) });
const allWon = [done("Alpha FC", "Beta FC", 2, 0, 5), done("Gamma FC", "Delta FC", 1, 0, 7), done("Eps FC", "Zeta FC", 3, 1, 9)];
const morning = async () => run({ odds, matches: [], state: emptyState(), now, send: fake().send });

test("first run: hello, then a good-morning message with singles and a package", async () => {
  const f = fake();
  const r = await run({ odds, matches: [], state: emptyState(), now, send: f.send });
  assert.equal(f.sent.length, 1 + 3 + 1);   // the welcome, then one message per signal: three picks and the package
  f.sent.slice(1).forEach((m) => assert.match(m, /^🚨 <b>NEW SIGNAL!<\/b>/));
  assert.match(f.sent[4], /One bet, 3 games<\/b>[\s\S]*Odds <b>1\.80/);
  assert.equal(Object.keys(r.state.signals).length, 3 + 1);
  assert.equal(new Set(Object.values(r.state.signals).map((s) => s.msgId)).size, 4, "every signal has its own message to reply under");
});

test("a second run the same morning sends nothing", async () => {
  const a = await morning(), f = fake();
  await run({ odds, matches: [], state: a.state, now: new Date(now.getTime() + 3600000), send: f.send });
  assert.equal(f.sent.length, 0);
});

test("no picks before the morning hour, and none from stale prices", async () => {
  const f = fake(), s = { ...emptyState(), hello: true };
  await run({ odds: { ...odds, updatedAt: "2026-12-17T04:00:00Z" }, matches: [], state: s, now: new Date("2026-12-17T05:00:00Z"), send: f.send });
  await run({ odds: { ...odds, updatedAt: "2026-12-10T04:00:00Z" }, matches: [], state: s, now, send: f.send });
  assert.equal(f.sent.length, 0);
});

test("a day with prices but nothing near the targets says so once; no prices at all stays quiet", async () => {
  const far = { updatedAt: now.toISOString(), sports: { football: [ev("A FC", "B FC", 2.5, 1.9, 5)] } };
  const f = fake();
  const r = await run({ odds: far, matches: [], state: { ...emptyState(), hello: true }, now, send: f.send });
  assert.equal(f.sent.length, 1); assert.match(f.sent[0], /Nothing is priced near/);
  assert.equal(r.state.lastSignalDay, "2026-12-17");
  const q = fake();
  await run({ odds: { updatedAt: now.toISOString(), sports: { football: [] } }, matches: [], state: { ...emptyState(), hello: true }, now, send: q.send });
  assert.equal(q.sent.length, 0);
});

test("results are replies under the morning message, one per decided bet, and only once", async () => {
  const first = await morning(), f = fake(), later = new Date(now.getTime() + 20 * 3600000);
  const r = await run({ odds, matches: allWon, state: first.state, now: later, send: f.send });
  const results = f.sent.filter((t) => /WON|LOST/.test(t));
  assert.equal(results.length, 4);
  const ids = Object.values(first.state.signals).map((s) => s.msgId).sort();
  assert.deepEqual(f.replies.filter(Boolean).sort(), ids, "each result is a reply under its own signal");
  assert.ok(f.sent.some((t) => /✅ <b>WON<\/b> · 3 games together · odds 1\.80/.test(t)));
  assert.ok(r.state.tally.won >= 1);
  const again = fake();
  await run({ odds, matches: allWon, state: r.state, now: later, send: again.send });
  assert.equal(again.sent.filter((t) => /WON|LOST/.test(t)).length, 0);
});

test("one missed game loses the package at once", async () => {
  const first = await morning();
  const pkg = first.state.signals[Object.keys(first.state.signals).find((k) => k.includes("pkg"))];
  assert.equal(settle(pkg, [done("Alpha FC", "Beta FC", 0, 1, 5)]), "lost");
  assert.equal(settle(pkg, []), null);
});

test("a game that never gets a result is set aside after three days", async () => {
  const first = await morning(), f = fake();
  const r = await run({ odds, matches: [], state: first.state, now: new Date(now.getTime() + 5 * 86400000), send: f.send });
  assert.ok(f.sent.some((t) => /NO RESULT FOUND/.test(t)));
  assert.equal(r.state.tally.won + r.state.tally.lost, 0);
});

test("evening recap: once, after the recap hour, with the day's score and the record", async () => {
  const first = await morning(), f = fake();
  const r = await run({ odds, matches: [allWon[0]], state: first.state, now: new Date("2026-12-17T21:30:00Z"), send: f.send });
  const recap = f.sent.find((t) => /End of day/.test(t));
  assert.ok(recap); assert.match(recap, /still waiting/); assert.match(recap, /Record since the channel started/);
  const again = fake();
  await run({ odds, matches: [allWon[0]], state: r.state, now: new Date("2026-12-17T22:00:00Z"), send: again.send });
  assert.ok(!again.sent.some((t) => /End of day/.test(t)));
});

test("weekly summary on Sundays only", async () => {
  const first = await morning(), f = fake();
  await run({ odds, matches: allWon, state: first.state, now: new Date("2026-12-20T22:00:00Z"), send: f.send });
  assert.ok(f.sent.some((t) => /This week/.test(t)));
  const g = fake();
  await run({ odds, matches: allWon, state: first.state, now: new Date("2026-12-19T22:00:00Z"), send: g.send });
  assert.ok(!g.sent.some((t) => /This week/.test(t)));
});

test("a failed send keeps what already went out", async () => {
  let n = 0;
  const r = await run({ odds, matches: [], state: emptyState(), now, send: async () => { if (++n === 2) throw new Error("boom"); return n; } });
  assert.equal(r.state.hello, true);
  assert.equal(r.state.lastSignalDay, "");
  assert.ok(r.error);
});

test("message text is escaped", () => {
  const o = { updatedAt: now.toISOString(), sports: { football: [ev("A<b>", "B&C", 1.22, 1.41, 5)] } };
  const all = buildSignals(o, now).items.map((i) => i.text).join("\n");
  assert.ok(!all.includes("A<b>")); assert.match(all, /A&lt;b&gt;/);
});

test("with analysis, each pick gets a Good / OK / Risky line, and risky legs stay out of the package", async () => {
  const mk = (id, name, pos, form) => ({ id: String(id), name, short: name, comp: "PL", domestic: true, position: pos, of: 20, played: 20, points: 60 - pos * 2, toTop: pos, toTop4: 0, toSafety: 10, form, formPts: form.reduce((a, r) => a + (r === "W" ? 3 : r === "D" ? 1 : 0), 0), gfpg: 2, gapg: 1,
    home: form[0] === "W" ? { p: 10, w: 8, d: 1, l: 1, gf: 22, ga: 6 } : { p: 10, w: 2, d: 2, l: 6, gf: 8, ga: 18 }, away: form[0] === "W" ? { p: 10, w: 6, d: 2, l: 2, gf: 16, ga: 9 } : { p: 10, w: 1, d: 2, l: 7, gf: 6, ga: 20 } });
  const teams = { 1: mk(1, "Alpha FC", 1, ["W","W","W","W","W"]), 2: mk(2, "Beta FC", 18, ["L","L","L","L","L"]), 3: mk(3, "Gamma FC", 3, ["L","L","L","L","L"]), 4: mk(4, "Delta FC", 2, ["W","W","W","W","W"]), 5: mk(5, "Eps FC", 2, ["W","W","D","W","W"]), 6: mk(6, "Zeta FC", 15, ["L","D","L","L","D"]) };
  const analysis = { teams, byKey: { "alpha": "1", "beta": "2", "gamma": "3", "delta": "4", "eps": "5", "zeta": "6" } };
  const s = buildSignals(odds, now, "UTC", analysis);
  const all = s.items.map((i) => i.text).join("\n");
  assert.match(all, /Good/); assert.ok(!/Risky|Gamma FC to win/.test(all), "a Risky pick is never sent");
  const pkg = s.items.find((i) => i.kind === "package");
  assert.ok(pkg && !pkg.legs.some((l) => l.label === "Gamma FC to win"));
});

test("the track record counts each decided pick under its tag, and packages apart", async () => {
  const f = fake();
  const a = await run({ odds, matches: [], state: emptyState(), now, send: f.send });                  // hello + morning picks
  const b = await run({ odds, matches: allWon, state: a.state, now: new Date(now.getTime() + 12 * 3600000), send: f.send });
  const st = b.state, r = st.record;
  assert.equal(st.tally.won + st.tally.lost, r.none.won + r.none.lost + r.package.won + r.package.lost);
  assert.equal(r.package.won, 1); assert.ok(r.none.won >= 1);
  assert.equal(r.good.won + r.good.lost + r.ok.won + r.ok.lost + r.risky.won + r.risky.lost, 0);   // no analysis was given: untagged
  assert.match(r.since, /^2026-12-1[78]$/);
});

import { bankOf } from "../scripts/package-run.mjs";
// the same three games, a day on: new prices that are still upcoming 12 hours later
const later = () => ({ updatedAt: new Date(now.getTime() + 12 * 3600000).toISOString(), sports: { football: [ev("Iota FC", "Kappa FC", 1.22, 1.41, 25), ev("Lambda FC", "Mu FC", 1.25, 1.45, 27), ev("Nu FC", "Xi FC", 1.18, 1.4, 29)] } });
test("the AI package run places a package, settles it, and compounds the bank", async () => {
  const f = fake(), st0 = { ...emptyState(), hello: true, lastSignalDay: "2026-12-17" };
  const a = await run({ odds, matches: [], state: st0, now, packageRun: true, send: f.send });
  const run1 = a.state.packageRun;
  assert.equal(run1.bets.length, 1); assert.ok(run1.bets[0].selections.length >= 2); assert.equal(run1.bets[0].stake, 100);
  assert.match(f.sent[f.sent.length - 1], /AI run · bet 1 of 10/);
  const b = await run({ odds: later(), matches: allWon, state: a.state, now: new Date(now.getTime() + 12 * 3600000), packageRun: true, send: f.send });
  const r = b.state.packageRun;
  assert.equal(r.bets[0].result, "won"); assert.equal(bankOf(r), Math.round(100 * r.bets[0].odds * 100) / 100);
  assert.equal(r.bets.length, 2, "the next round is placed from the grown bank");
  assert.equal(r.bets[1].stake, r.bets[0].returnAmount);
});

test("a lost package ends the run and a fresh one starts from the beginning", async () => {
  const f = fake(), st0 = { ...emptyState(), hello: true, lastSignalDay: "2026-12-17" };
  const a = await run({ odds, matches: [], state: st0, now, packageRun: true, send: f.send });
  const lostAll = allWon.map((m) => ({ ...m, homeScore: 0, awayScore: 3 }));
  const b = await run({ odds: later(), matches: lostAll, state: a.state, now: new Date(now.getTime() + 12 * 3600000), packageRun: true, send: f.send });
  const r = b.state.packageRun;
  assert.equal(r.history.length, 1); assert.equal(r.history[0].wins, 0); assert.equal(r.run, 2);
  assert.equal(r.bets.length, 1); assert.equal(r.bets[0].stake, 100);
  assert.ok(f.sent.some((m) => /LOST/.test(m) && /new run starts/.test(m)));
});

test("if sending breaks off after some signals, the next run sends only the rest", async () => {
  const sent = [];
  let n = 0;
  const flaky = async (text) => { if (++n === 3) throw new Error("network"); sent.push(text); return n; };   // welcome, one signal, then it breaks
  const a = await run({ odds, matches: [], state: emptyState(), now, send: flaky });
  assert.ok(a.error);
  const f = fake();
  const b = await run({ odds, matches: [], state: a.state, now: new Date(now.getTime() + 600000), send: f.send });
  assert.equal(Object.keys(b.state.signals).length, 4);
  assert.equal(f.sent.length, 3, "only the three signals that were not yet sent go out");
  assert.equal(b.state.lastSignalDay, "2026-12-17");
});

test("a goal in a game of an open pick is a reply under that pick, once, saying what it means", async () => {
  const a = await morning(), id = Object.values(a.state.signals).find((s) => s.kind === "single" && s.legs[0].match.startsWith("Alpha"));
  const live = (hs, as) => [{ home: "Alpha FC", away: "Beta FC", homeFull: "Alpha FC", awayFull: "Beta FC", status: "IN_PLAY", homeScore: hs, awayScore: as, utcDate: k(5) }];
  const f = fake(), later = new Date(now.getTime() + 6 * 3600000);
  const one = await run({ odds, matches: live(1, 0), state: a.state, now: later, send: f.send });
  const goals = f.sent.filter((t) => /GOAL/.test(t));
  assert.equal(goals.length, 1); assert.match(goals[0], /Alpha FC 1-0 Beta FC/); assert.equal(f.replies[f.sent.indexOf(goals[0])], id.msgId);
  const f2 = fake();
  await run({ odds, matches: live(1, 0), state: one.state, now: later, send: f2.send });
  assert.equal(f2.sent.filter((t) => /GOAL/.test(t)).length, 0, "the same score is not sent twice");
  const f3 = fake();
  await run({ odds, matches: live(1, 1), state: one.state, now: later, send: f3.send });
  assert.equal(f3.sent.filter((t) => /GOAL/.test(t)).length, 1);
});
