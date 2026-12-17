import { test } from "node:test";
import assert from "node:assert/strict";
import { run, emptyState, buildSignals, settle } from "../scripts/telegram.mjs";

const now = new Date("2026-12-17T08:00:00Z");
const k = (h) => new Date(now.getTime() + h * 3600000).toISOString();
const ev = (h, a, p, o, hrs) => ({ sportKey: "soccer_epl", home: h, away: a, commence: k(hrs), best: { [h]: { price: p }, [a]: { price: 9 }, Draw: { price: 6 } }, totals: { "2.5": { over: { price: o }, under: { price: 2.8 } } } });
const odds = { updatedAt: now.toISOString(), sports: { football: [ev("Alpha FC", "Beta FC", 1.22, 1.41, 5), ev("Gamma FC", "Delta FC", 1.25, 1.45, 7), ev("Eps FC", "Zeta FC", 1.18, 1.4, 9)] } };
const fake = () => { const sent = []; return { sent, send: async (t) => { sent.push(t); return sent.length; } }; };

test("first run: hello, then one picks message with singles and a package", async () => {
  const f = fake();
  const r = await run({ odds, matches: [], state: emptyState(), now, send: f.send });
  assert.equal(f.sent.length, 2);
  assert.match(f.sent[1], /Near 1\.20/); assert.match(f.sent[1], /Near 1\.40/); assert.match(f.sent[1], /Package · 3 games · odds 1\.80/);
  assert.equal(Object.keys(r.state.signals).length, 3 + 3 + 1);
});

test("a second run the same day sends nothing", async () => {
  const f = fake();
  const a = await run({ odds, matches: [], state: emptyState(), now, send: fake().send });
  const b = await run({ odds, matches: [], state: a.state, now: new Date(now.getTime() + 3600000), send: f.send });
  assert.equal(f.sent.length, 0);
});

test("no picks before the morning hour, and none from stale prices", async () => {
  const early = new Date("2026-12-17T05:00:00Z"), f = fake();
  const s = { ...emptyState(), hello: true };
  await run({ odds: { ...odds, updatedAt: "2026-12-17T04:00:00Z" }, matches: [], state: s, now: early, send: f.send });
  assert.equal(f.sent.length, 0);
  await run({ odds: { ...odds, updatedAt: "2026-12-10T04:00:00Z" }, matches: [], state: s, now, send: f.send });
  assert.equal(f.sent.length, 0);
});

const done = (h, a, hs, as, hrs) => ({ home: h, away: a, homeFull: h, awayFull: a, status: "FINISHED", homeScore: hs, awayScore: as, utcDate: k(hrs) });

test("results: a package wins only when every game wins, and is reported once", async () => {
  const first = await run({ odds, matches: [], state: emptyState(), now, send: fake().send });
  const later = new Date(now.getTime() + 20 * 3600000), f = fake();
  const all = [done("Alpha FC", "Beta FC", 2, 0, 5), done("Gamma FC", "Delta FC", 1, 0, 7), done("Eps FC", "Zeta FC", 3, 1, 9)];
  const r = await run({ odds, matches: all, state: first.state, now: later, send: f.send });
  assert.equal(f.sent.length, 1);
  assert.match(f.sent[0], /Package · 3 games · 1\.80/); assert.match(f.sent[0], /won/);
  assert.ok(r.state.tally.won >= 1); assert.match(f.sent[0], /✅ <b>Package/);
  const again = fake();
  await run({ odds, matches: all, state: r.state, now: later, send: again.send });
  assert.equal(again.sent.length, 0);
});

test("one missed game loses the package at once", async () => {
  const first = await run({ odds, matches: [], state: emptyState(), now, send: fake().send });
  const pkg = first.state.signals[Object.keys(first.state.signals).find((k) => k.includes("pkg"))];
  const ms = [done("Alpha FC", "Beta FC", 0, 1, 5)];
  assert.equal(settle(pkg, ms), "lost");
  assert.equal(settle(pkg, []), null);
});

test("a game that never gets a result is set aside after three days", async () => {
  const first = await run({ odds, matches: [], state: emptyState(), now, send: fake().send });
  const f = fake();
  const r = await run({ odds, matches: [], state: first.state, now: new Date(now.getTime() + 5 * 86400000), send: f.send });
  assert.ok(f.sent.some((t) => /no result found/.test(t)));
  assert.equal(r.state.tally.won + r.state.tally.lost, 0);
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
  const s = buildSignals(o, now);
  assert.ok(!s.text.includes("A<b>")); assert.match(s.text, /A&lt;b&gt;/);
});
