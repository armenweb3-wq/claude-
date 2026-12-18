/*
 * What the AI web check found about a game (ai-checks.json, written by scripts/ai-check.mjs).
 * Used by the app (script tag) and by the Telegram sender (node). The words come from web pages,
 * so anything that could be markup is removed here, at the one place they are read.
 */
(function (g) {
  const SAY = { keep: "✅ AI check: no problem found", warn: "⚠️ AI check: careful", skip: "⛔ AI check: skip" };
  const clean = (s) => String(s == null ? "" : s).replace(/[<>&"`]/g, " ").replace(/\s+/g, " ").trim().slice(0, 220);
  const url = (u) => (/^https?:\/\/[^\s<>"'`]+$/.test(u || "") ? u.slice(0, 300) : "");
  const keyOf = (home, away, kickoff) => `${g.Teams.key(home)}|${g.Teams.key(away)}|${String(kickoff).slice(0, 10)}`;
  // One pick on one game. A verdict belongs to the pick it was given for, not to another bet on the same game.
  function of(checks, sel) {
    if (!checks || !checks.games || !sel.match || !sel.kickoff) return null;
    const [home, away] = sel.match.split(" vs ");
    const game = checks.games[keyOf(home, away, sel.kickoff)];
    const p = game && game.picks && game.picks[sel.label];
    if (!p) return null;
    const stage = p.final ? "final" : "morning", c = p[stage];
    if (!c || !SAY[c.verdict]) return null;
    return { stage, verdict: c.verdict, title: (stage === "final" ? "Last check · " : "") + SAY[c.verdict], reason: clean(c.reason), source: url(c.source) };
  }
  g.Check = { of, keyOf, clean, url, SAY };
})(globalThis);
