import { test } from "node:test";
import assert from "node:assert";
// Only the check script is imported here, as the job runs it: it must load everything it uses.
import { main } from "../scripts/ai-check.mjs";

test("the check runs on its own from the odds to the saved verdict", async () => {
  const now = new Date("2026-12-19T12:00:00Z"), files = {
    "odds.json": { updatedAt: now.toISOString(), sports: { football: [{ home: "Lazio", away: "Roma", commence: "2026-12-19T18:00:00Z", best: { Lazio: 1.22 } }] } },
  };
  let saved;
  await main({ key: "k", now, read: (f, d) => files[f] || d, write: (x) => { saved = x; },
    fetcher: async () => ({ ok: true, json: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: '[{"n":1,"verdict":"keep","reason":"ok","source":"https://e.com"}]' }] }) }) });
  assert.equal(saved.morningDay, "2026-12-19");
  assert.equal(Object.values(saved.games)[0].picks["Lazio to win"].morning.verdict, "keep");
});
