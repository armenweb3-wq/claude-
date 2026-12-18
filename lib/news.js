/*
 * Who is missing, and what that does to a pick. Shared by the page and the Telegram sender.
 * The data comes from team-news.json (API-Football, written by scripts/team-news.mjs).
 * Rules: 2+ key players out on the side that matters = the pick is dropped; 1 = never better than OK.
 * "Key" = a regular starter or a top scorer this season. Doubtful players are named but not counted.
 */
(function (g) {
  const T = () => g.Teams;
  const words = (n) => T().key(n).split(" ").filter(Boolean);
  // feeds spell clubs differently ("Newcastle" / "Newcastle United"): every word of the shorter is in the longer
  const same = (a, b) => {
    const x = words(a), y = words(b), [s, l] = x.length <= y.length ? [x, y] : [y, x];
    return s.length > 0 && s.every((w) => l.includes(w));
  };
  function game(news, e) {
    const at = new Date(e.commence || e.kickoff).getTime();
    return ((news && news.games) || []).find((x) => Math.abs(new Date(x.kickoff).getTime() - at) <= 3 * 3600000
      && same(x.home.name, e.home) && same(x.away.name, e.away)) || null;
  }
  const keyOut = (side) => side.out.filter((p) => p.key && !p.doubt).concat(side.rested || []);
  const list = (side) => `${side.name} without ${keyOut(side).slice(0, 5).map((p) => p.name + (p.why ? ` (${p.why})` : "")).join(", ")}`;
  function judge(sel, x) {
    if (!x) return { checked: false, drop: false, cap: false, lines: [] };
    let sides = [x.home, x.away];   // goals and draws depend on both teams
    if (sel.type === "team_win") sides = same(sel.team, x.home.name) ? [x.home] : [x.away];
    const hit = sides.filter((s) => keyOut(s).length);
    const lines = hit.map(list);
    [x.home, x.away].forEach((s) => { if (s.bigGame) lines.push(`${s.name}: ${s.bigGame}`); });
    return { checked: true, drop: sides.some((s) => keyOut(s).length >= 2), cap: hit.length > 0, lines };
  }
  // the same for an odds event
  const forEvent = (news, sel, e) => judge(sel, game(news, e));
  // for a saved leg ("Home vs Away" + kick-off)
  const forLeg = (news, leg) => { const [home, away] = (leg.match || "").split(" vs "); return judge(leg, game(news, { home, away, commence: leg.kickoff })); };
  g.News = { same, game, judge, forEvent, forLeg };
})(globalThis);
