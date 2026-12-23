import { test } from "node:test";
import assert from "node:assert";
import { morningList, finalList, parse, ask, record } from "../scripts/ai-check.mjs";
import { run, buildSignals, emptyState } from "../scripts/telegram.mjs";

const now = new Date("2026-12-19T12:00:00Z");
const odds = { updatedAt: now.toISOString(), sports: { football: [{ home: "Lazio", away: "Roma", commence: "2026-12-19T13:00:00Z", sportKey: "soccer_italy_serie_a", best: { Lazio: 1.22 } }] } };
const sel = morningList(odds, now)[0].sel;
const checksWith = (stage, verdict) => { const c = { games: {} }; record(c, [{ sel, verdict, reason: "Two strikers out", source: "https://example.com/a" }], stage, now); return c; };

test("the answer is read safely: unknown verdicts dropped, markup and odd links removed", () => {
  const out = parse('notes [{"n":1,"verdict":"skip","reason":"<b>x</b>","source":"javascript:alert(1)"},{"n":2,"verdict":"keep"},{"n":1,"verdict":"sure"}]', [{ sel }]);
  assert.equal(out.length, 1); assert.ok(!/[<>]/.test(out[0].reason)); assert.equal(out[0].source, "");
  assert.throws(() => parse("no list here", [{ sel }]));
});

test("a skip is not sent; a game near kick-off gets one last check and one reply", async () => {
  assert.equal(buildSignals(odds, now, "UTC", null, null, checksWith("morning", "skip")).items.length, 0);
  assert.equal(finalList(checksWith("morning", "keep"), null, now).length, 1);
  assert.equal(finalList(checksWith("final", "keep"), null, now).length, 0);
  assert.equal(finalList(checksWith("morning", "keep"), null, new Date("2026-12-19T09:00:00Z")).length, 0);
  const st = emptyState(); st.hello = true; st.lastSignalDay = "2026-12-19";
  st.signals.a = { id: "a", kind: "single", odds: 1.22, legs: [sel], msgId: 7, sent: now.toISOString(), result: null };
  const sent = [], go = (state) => run({ odds, matches: [], state, now, checks: checksWith("final", "warn"), send: async (t, r) => { sent.push([t, r]); return 9; } });
  const first = await go(st); await go(first.state);
  assert.equal(sent.length, 1); assert.match(sent[0][0], /CAREFUL/); assert.equal(sent[0][1], 7);
});

test("the search is asked for with a limit, a paused answer is continued, and a refusal is an error", async () => {
  const bodies = [];
  const answers = [{ stop_reason: "pause_turn", content: [] }, { stop_reason: "end_turn", usage: { input_tokens: 1000000, server_tool_use: { web_search_requests: 2 } }, content: [{ type: "text", text: '[{"n":1,"verdict":"keep","reason":"ok","source":"https://e.com"}]' }] }];
  const out = await ask("k", [{ sel }], "morning", now, async (u, o) => { bodies.push(JSON.parse(o.body)); const j = answers.shift(); return { ok: true, json: async () => j }; });
  assert.equal(bodies.length, 2); assert.equal(bodies[0].tools[0].max_uses, 5); assert.equal(out.results[0].verdict, "keep"); assert.ok(Math.abs(out.cost - 4.02) < 1e-9);
  await assert.rejects(ask("k", [{ sel }], "final", now, async () => ({ ok: true, json: async () => ({ stop_reason: "refusal", content: [] }) })), /did not finish/);
});
