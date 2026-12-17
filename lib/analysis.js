/*
 * Turns the collected facts into a plain-words read of a bet: Good / OK / Risky, and the reasons.
 * It is a rule of thumb on table, form and goals, NOT a prediction, and it knows nothing about injuries or line-ups.
 * Used by the page (script tag) and by the Telegram sender (node).
 */
(function (g) {
  const T = () => g.Teams;
  const ord = (n) => n + (["th", "st", "nd", "rd"][(n % 100 >> 3 ^ 1) && n % 10 < 4 ? n % 10 : 0]);

  function find(analysis, name) {
    if (!analysis || !analysis.byKey) return null;
    const id = analysis.byKey[T().key(name)];
    return id ? analysis.teams[id] : null;
  }

  // What is riding on the game for this club, in a few words.
  function stakes(t) {
    if (!t || !t.domestic || t.played < 5) return "";
    const n = t.of, p = t.position;
    if (p <= 2 || (t.toTop != null && t.toTop <= 3 && p <= 4)) return "in the title race";
    if (p <= 5 && (t.toTop4 == null || t.toTop4 <= 3)) return "fighting for the top four";
    if (p > n - 3 || (t.toSafety != null && t.toSafety <= 2 && p > n - 6)) return "fighting against relegation";
    return "";
  }

  const formStr = (t) => (t && t.form && t.form.length ? t.form.join(" ") : "no recent games");
  const label = (t) => (t.short || t.name);
  function line(t) {
    const st = stakes(t);
    return `${label(t)} ${t.domestic ? ord(t.position) : ""}${t.domestic ? ", " : ""}form ${formStr(t)}${st ? ", " + st : ""}`;
  }

  // Assess one selection (from lib/picks.js) in event e. Returns null when there is nothing honest to say.
  function assess(sel, e, analysis) {
    const h = find(analysis, e.home), a = find(analysis, e.away);
    if (!h || !a || !sel) return null;
    const notes = [line(h), line(a)];
    let score = 0, level = "ok";
    if (sel.type === "team_win") {
      const mine = T().key(sel.team) === T().key(e.home) ? h : a, opp = mine === h ? a : h;
      if (mine.domestic && opp.domestic) {
        if (mine.position <= opp.position - 5) score++; else if (mine.position > opp.position + 3) score--;
      }
      if (mine.formPts >= 10) score++; if (mine.formPts <= 5) score -= 2;
      if (opp.formPts >= 10) score--; if (opp.formPts <= 4) score++;
      if (mine.form.length < 3) score = Math.min(score, 0);
      level = score >= 2 ? "good" : score >= 0 ? "ok" : "risky";
      if (mine.formPts <= 5) notes.push(`${label(mine)} are on a poor run`);
      if (opp.formPts >= 10) notes.push(`${label(opp)} are in strong form`);
    } else if (sel.type === "over_goals" || sel.type === "under_goals") {
      if (h.gfpg == null || a.gfpg == null || h.gapg == null || a.gapg == null) return null;
      const expected = (h.gfpg + a.gapg + a.gfpg + h.gapg) / 2;
      const over = sel.type === "over_goals", margin = over ? expected - sel.line : sel.line - expected;
      level = margin >= 0.6 ? "good" : margin >= 0.2 ? "ok" : "risky";
      notes.push(`Recent games give about ${expected.toFixed(1)} goals here (line ${sel.line})`);
    } else if (sel.type === "draw") {
      level = "risky"; notes.push("A draw is the hardest result to call");
    } else return null;
    return { level, notes, short: notes.slice(0, 2).join(" · v ").replace(" · v ", "  v  ") };
  }

  g.Analysis = { find, assess, stakes, formStr };
})(globalThis);
