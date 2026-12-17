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

  const rec = (r) => (r && r.p ? `${r.w} won, ${r.d} drawn, ${r.l} lost` : "");
  const ppg = (r) => (r && r.p >= 3 ? (r.w * 3 + r.d) / r.p : null);
  const gpg = (r) => (r && r.p >= 3 ? [r.gf / r.p, r.ga / r.p] : null);
  const daysBetween = (iso, kick) => (iso && kick ? Math.floor((new Date(kick) - new Date(iso)) / 86400000) : null);

  // Checkable facts about one game, each a plain sentence. Returns { facts, h, a }.
  function facts(e, analysis) {
    const h = find(analysis, e.home), a = find(analysis, e.away);
    if (!h || !a) return null;
    const out = [], H = h.short || h.name, A = a.short || a.name;
    if (rec(h.home) && h.home.p >= 3) out.push(`${H} at home: ${rec(h.home)} (${h.home.gf}-${h.home.ga} goals)`);
    if (rec(a.away) && a.away.p >= 3) out.push(`${A} away: ${rec(a.away)} (${a.away.gf}-${a.away.ga} goals)`);
    if (h.domestic && a.domestic) out.push(`Table: ${H} ${ord(h.position)}, ${A} ${ord(a.position)}`);
    const sh = stakes(h), sa = stakes(a);
    if (sh) out.push(`${H} are ${sh}`); if (sa) out.push(`${A} are ${sa}`);
    const rh = daysBetween(h.lastGame, e.commence), ra = daysBetween(a.lastGame, e.commence);
    if (rh != null && ra != null && (rh <= 3 || ra <= 3) && Math.abs(rh - ra) >= 2) out.push(`Rest: ${H} ${rh} days, ${A} ${ra} days since their last game`);
    const mk = Math.min(h.id, a.id) + "-" + Math.max(h.id, a.id), met = (analysis.meetings || {})[mk];
    if (met && met.length) { const m = met[met.length - 1]; out.push(`Last meeting (${m[0]}): ${m[1] == h.id ? H : A} ${m[3]}-${m[4]} ${m[2] == h.id ? H : A}`); }
    if (h.form.length >= 3) out.push(`Last five: ${H} ${h.form.join("")}, ${A} ${a.form.join("")}`);
    return { facts: out, h, a };
  }

  // Assess one selection (from lib/picks.js) in event e. A rule of thumb on venue form, table and goals.
  function assess(sel, e, analysis) {
    const f = facts(e, analysis);
    if (!f || !sel) return null;
    const { h, a } = f;
    let score = 0, level = "ok";
    if (sel.type === "team_win") {
      const isHome = T().key(sel.team) === T().key(e.home), mine = isHome ? h : a, opp = isHome ? a : h;
      const mp = ppg(isHome ? mine.home : mine.away), op = ppg(isHome ? opp.away : opp.home);
      if (mp != null && op != null) { if (mp - op >= 1) score += 2; else if (mp - op >= 0.4) score += 1; else if (mp - op < 0) score -= 1; if (mp < 1.2) score -= 1; }
      else score -= 1;
      if (mine.formPts >= 10) score++; if (mine.formPts <= 5) score -= 1;
      if (opp.formPts >= 10) score--; if (opp.formPts <= 4) score++;
      level = score >= 3 ? "good" : score >= 1 ? "ok" : "risky";
      const mine_ = (mine.short || mine.name) + " ", first = f.facts.findIndex((x) => x.startsWith(mine_) && / (at home|away):/.test(x));
      if (first > 0) f.facts.unshift(f.facts.splice(first, 1)[0]);   // the side you are backing comes first
    } else if (sel.type === "over_goals" || sel.type === "under_goals") {
      const hg = gpg(h.home), ag = gpg(a.away);
      if (!hg || !ag) return null;
      const expected = (hg[0] + ag[1] + ag[0] + hg[1]) / 2;
      const over = sel.type === "over_goals", margin = over ? expected - sel.line : sel.line - expected;
      level = margin >= 0.6 ? "good" : margin >= 0.2 ? "ok" : "risky";
      f.facts.unshift(`Goals expected from these two at this venue: about ${expected.toFixed(1)} (line ${sel.line})`);
    } else if (sel.type === "draw") {
      level = "risky"; f.facts.unshift("A draw is the hardest result to call");
    } else return null;
    return { level, notes: f.facts, short: f.facts.slice(0, 2).join(" · ") };
  }

  g.Analysis = { find, assess, facts, stakes, formStr };
})(globalThis);
