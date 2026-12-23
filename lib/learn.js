// What the bot's own history says: do prices, form and missing players predict results, and where are the prices wrong?
// rows come from scripts/history.mjs. f = [hPos, hFormPts, hGF, hGA, aPos, ...], x = [hKeyOut, aKeyOut, hRested, aRested].
(function (g) {
  const pct = (x) => Math.round(x * 100);
  const done = (rows) => (rows || []).filter((r) => r.r && r.o && r.o[0] > 1 && r.o[2] > 1 && r.o[1] > 1);
  // Bookmaker prices with their margin taken out.
  function fair(r) {
    const p = r.o.map((x) => 1 / x), s = p[0] + p[1] + p[2];
    return p.map((x) => x / s);
  }
  const outcome = (r) => (r.r[0] > r.r[1] ? 0 : r.r[0] === r.r[1] ? 1 : 2);
  const band = (rows, pick, edges) => edges.slice(0, -1).map((lo, i) => {
    const l = rows.filter((r) => { const p = pick(r); return p >= lo && p < edges[i + 1]; });
    return { lo, hi: edges[i + 1], n: l.length, implied: l.length ? l.reduce((a, r) => a + pick(r), 0) / l.length : 0, actual: 0, l };
  }).filter((b) => b.n);

  function report(all) {
    const rows = done(all);
    // 1. the favourite: does a side priced at X% win X% of the time?
    const fav = band(rows, (r) => Math.max(...fair(r)), [0, 0.5, 0.6, 0.7, 1.01]).map((b) => ({ ...b, actual: b.l.filter((r) => { const p = fair(r); return outcome(r) === p.indexOf(Math.max(...p)); }).length / b.n }));
    // 2. over 2.5 goals
    const ov = rows.filter((r) => r.t && r.t[0] > 1 && r.t[1] > 1);
    const over = band(ov, (r) => { const a = 1 / r.t[0], b = 1 / r.t[1]; return a / (a + b); }, [0, 0.45, 0.55, 1.01]).map((b) => ({ ...b, actual: b.l.filter((r) => r.r[0] + r.r[1] > 2.5).length / b.n }));
    // 3. a side missing key players: does it do worse than its price says?
    const missing = [0, 2].map((side) => {
      const l = rows.filter((r) => r.x && r.x[side / 2] >= 1);
      return { side: side === 0 ? "home" : "away", n: l.length, implied: l.length ? l.reduce((a, r) => a + fair(r)[side], 0) / l.length : 0, actual: l.length ? l.filter((r) => outcome(r) === side).length / l.length : 0 };
    });
    const m = missing[0].n + missing[1].n;
    const mi = m ? (missing[0].implied * missing[0].n + missing[1].implied * missing[1].n) / m : 0, ma = m ? (missing[0].actual * missing[0].n + missing[1].actual * missing[1].n) / m : 0;
    // 4. the AI's morning check of the day's picks: did the picks it kept win more than the ones it warned about?
    const checked = (all || []).flatMap((r) => (r.v || []).filter((x) => x.w === true || x.w === false));
    const ai = ["keep", "warn", "skip"].map((k) => { const l = checked.filter((x) => x.v === k); return { v: k, n: l.length, won: l.filter((x) => x.w).length }; });
    return { games: rows.length, fav, over, missing: { n: m, implied: mi, actual: ma }, ai, checked: checked.length };
  }

  function view(all) {
    const r = report(all), enough = r.games >= 100;
    const line = (b, what) => `<div class="d-sub">${what}: priced ${pct(b.implied)}% · happened <b>${pct(b.actual)}%</b> (${b.n} games)</div>`;
    return `<div class="d-card"><div class="d-top"><span>What the history says</span></div>
      <div class="d-sub">${r.games} finished games remembered. ${enough ? "" : "Too few to trust yet; it grows every day."}</div>
      ${r.games ? `<div class="d-sub"><b>Favourites</b> (the price says how often they win)</div>${r.fav.map((b) => line(b, `Favourite at ${pct(b.lo)}–${Math.min(100, pct(b.hi))}%`)).join("")}
      <div class="d-sub"><b>Over 2.5 goals</b></div>${r.over.map((b) => line(b, `Priced ${pct(b.lo)}–${Math.min(100, pct(b.hi))}%`)).join("")}
      ${r.missing.n ? `<div class="d-sub"><b>A side missing a key player</b></div>${line(r.missing, "Win chance")}` : ""}` : ""}
      <div class="d-sub"><b>The AI's daily check of the picks</b> ${r.checked ? "" : "(nothing finished yet)"}</div>${r.ai.filter((x) => x.n).map((x) => `<div class="d-sub">${{ keep: "Kept", warn: "Warned about", skip: "Told you to skip" }[x.v]}: the pick won <b>${pct(x.won / x.n)}%</b> (${x.won} of ${x.n})</div>`).join("")}
      <div class="d-sub">Where "happened" is clearly above "priced", the price was too cautious. Where it is below, avoid it.</div></div>`;
  }
  g.Learn = { report, view, fair };
  g.Learn.load = async () => {
    try { const r = await fetch("./telegram-state.json?t=" + Date.now(), { cache: "no-store" }); if (!r.ok) return; const s = await r.json(); const el = g.document.getElementById("learnBox"); if (el) el.innerHTML = view(s.history); } catch {}
  };
})(globalThis);
