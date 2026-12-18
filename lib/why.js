/*
 * One bet, argued both ways: why it could come in, and why it might not. Facts only, from the
 * analysis and the team news. Used by the app's "Why?" page.
 */
(function (g) {
  const rec = (r) => `${r.w} won, ${r.d} drawn, ${r.l} lost`;
  const five = (t) => { const c = (x) => t.form.filter((r) => r === x).length, n = (v, w) => `${v} ${w}${v === 1 ? "" : "s"}`; return `${n(c("W"), "win")}, ${n(c("D"), "draw")}, ${c("L")} lost`; };
  const sn = (t) => t.short || t.name;
  const ord = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th");
  const plain = (sel) => sel.type === "over_goals" ? `${Math.ceil(sel.line)} or more goals` : sel.type === "under_goals" ? `${Math.floor(sel.line)} or fewer goals` : sel.label;
  const missing = (side) => side.out.filter((p) => p.key && !p.doubt).concat(side.rested || []).length;

  function reasons(sel, e, analysis, game) {
    const yes = [], no = [];
    const h = g.Analysis.find(analysis, e.home), a = g.Analysis.find(analysis, e.away);
    if (h && a) {
      if (sel.type === "team_win") {
        const home = g.Teams.key(sel.team) === g.Teams.key(e.home), me = home ? h : a, op = home ? a : h;
        const mr = home ? me.home : me.away, or = home ? op.away : op.home;
        if (mr && mr.p) (mr.w > mr.l && mr.w * 2 >= mr.p ? yes : no).push(`${sn(me)} ${home ? "at home" : "away"}: ${rec(mr)}`);
        if (or && or.p) (or.l >= or.w ? yes : no).push(`${sn(op)} ${home ? "away" : "at home"}: ${rec(or)}`);
        if (me.domestic && op.domestic) (me.position < op.position ? yes : no).push(`Table: ${sn(me)} ${ord(me.position)}, ${sn(op)} ${ord(op.position)}`);
        const st = g.Analysis.stakes(me); if (st) yes.push(`${sn(me)} are ${st}`);
        if (me.form.length) (me.formPts >= 10 ? yes : no).push(`${sn(me)}, last five: ${five(me)}`);
        if (op.form.length) (op.formPts <= 6 ? yes : no).push(`${sn(op)}, last five: ${five(op)}`);
      } else if (h.home && a.away && h.home.p && a.away.p) {
        const over = sel.type === "over_goals";
        const exp = (h.home.gf / h.home.p + a.away.ga / a.away.p + a.away.gf / a.away.p + h.home.ga / h.home.p) / 2;
        ((over ? exp > sel.line : exp < sel.line) ? yes : no).push(`About ${exp.toFixed(1)} goals expected from these two here`);
        [[h, h.home, "at home"], [a, a.away, "away"]].forEach(([t, r, w]) => {
          const per = (r.gf + r.ga) / r.p;
          ((over ? per > sel.line : per < sel.line) ? yes : no).push(`${sn(t)} ${w}: ${per.toFixed(1)} goals a game`);
        });
      }
    }
    if (game) {
      const sides = [game.home, game.away];
      if (sel.type === "team_win") {
        const mine = g.News.same(sel.team, game.home.name) ? 0 : 1, m = missing(sides[mine]), o = missing(sides[1 - mine]);
        if (m) no.push(`${sides[mine].name} miss ${m} regular${m > 1 ? "s" : ""}`);
        if (o) yes.push(`${sides[1 - mine].name} miss ${o} regular${o > 1 ? "s" : ""}`);
        if (!m && !o) yes.push("No regular player reported missing");
      } else sides.forEach((s) => { const m = missing(s); if (m) no.push(`${s.name} miss ${m} regular${m > 1 ? "s" : ""}`); });
    }
    return { yes, no };
  }
  g.Why = { reasons, plain };
})(globalThis);
