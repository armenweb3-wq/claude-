// Corners, cards, both teams to score and goalscorers: the prices (from API-Football, via team-news.json),
// and how such a pick on a slip is settled from the ESPN match report.
(function (g) {
  const TYPES = ["corners_over", "corners_under", "cards_over", "cards_under", "yellows_over", "yellows_under", "scorer"];
  const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").trim();
  const samePlayer = (pick, name) => { const a = plain(pick).split(/\s+/), b = plain(name).split(/\s+/); return !!a[0] && a[a.length - 1] === b[b.length - 1] && (a.length === 1 || a[0][0] === b[0][0]); };

  // What a match report says: corners and cards of both teams together, who scored, who played.
  function facts(data) {
    const teams = ((data || {}).boxscore || {}).teams || [];
    const total = (name) => { let n = 0; for (const t of teams) { const s = (t.statistics || []).find((x) => x.name === name); if (!s) return null; n += Number(s.displayValue); } return teams.length === 2 && !isNaN(n) ? n : null; };
    const yellows = total("yellowCards"), reds = total("redCards");
    const scorers = (data.keyEvents || []).filter((e) => { const k = String((e.type || {}).type || ""); return /^goal|^penalty---scored/.test(k) && !/own|disallow/.test(k); })
      .map((e) => (((e.participants || [])[0] || {}).athlete || {}).displayName).filter(Boolean);
    const played = (data.rosters || []).flatMap((r) => r.roster || []).filter((p) => p.starter || p.subbedIn).map((p) => (p.athlete || {}).displayName).filter(Boolean);
    return { corners: total("wonCorners"), yellows, cards: yellows == null || reds == null ? null : yellows + reds, scorers, played };
  }

  // hit, miss, pending, or manual when the report cannot say (the player did not play, no numbers).
  function settle(sel, m) {
    if (!m || !m.facts) return "pending";
    const fin = m.status === "FINISHED", f = m.facts;
    if (sel.type === "scorer") {
      if (f.scorers.some((n) => samePlayer(sel.team, n))) return "hit";
      if (!fin) return "pending";
      return f.played.some((n) => samePlayer(sel.team, n)) ? "miss" : "manual";
    }
    const [what, way] = sel.type.split("_"), n = f[what], line = Number(sel.line);
    if (n == null || !(line > 0)) return fin ? "manual" : "pending";
    if (way === "over") return n > line ? "hit" : fin ? "miss" : "pending";
    return n > line ? "miss" : fin ? (n === line ? "manual" : "hit") : "pending";
  }

  // API-Football's /odds answer -> the few prices worth showing, best price across bookmakers.
  function prices(response) {
    const best = {};
    for (const bk of ((response || [])[0] || {}).bookmakers || []) {
      for (const bet of bk.bets || []) {
        const kind = /^corners over.?under$/i.test(bet.name) ? "corners" : /^cards over.?under$/i.test(bet.name) ? "cards" : /^anytime goal ?scorer$/i.test(bet.name) ? "scorer"
          : /^both teams (to )?score$/i.test(bet.name) ? "btts" : /^double chance$/i.test(bet.name) ? "double" : null;
        if (!kind) continue;
        for (const v of bet.values || []) { const k = String(v.value), o = Number(v.odd); best[kind] = best[kind] || {}; if (o > 1 && !(best[kind][k] >= o)) best[kind][k] = o; }
      }
    }
    const out = [];
    const line = (kind, title) => {   // the line priced closest to even money
      const over = Object.entries(best[kind] || {}).filter(([k]) => /^over [\d.]*\.5$/i.test(k)).sort((a, b) => Math.abs(a[1] - 1.9) - Math.abs(b[1] - 1.9))[0];
      if (!over) return;
      const n = over[0].split(" ")[1];
      out.push({ title, options: [["Over " + n, over[1]], ["Under " + n, best[kind]["Under " + n]]].filter((x) => x[1]) });
    };
    line("corners", "Corners"); line("cards", "Cards");
    if (best.btts) out.push({ title: "Both teams score", options: ["Yes", "No"].filter((k) => best.btts[k]).map((k) => [k, best.btts[k]]) });
    if (best.double) out.push({ title: "Win or draw", options: [["Home/Draw", "Home or draw"], ["Draw/Away", "Away or draw"]].filter(([k]) => best.double[k]).map(([k, t]) => [t, best.double[k]]) });
    if (best.scorer) out.push({ title: "To score", options: Object.entries(best.scorer).sort((a, b) => a[1] - b[1]).slice(0, 6).map(([k, o]) => [k.replace(/[<>&"`]/g, ""), o]) });
    return out;
  }

  // A player the team news says is out is not offered as a scorer, whatever price a bookmaker still shows.
  function fit(game) {
    const gone = ["home", "away"].flatMap((w) => ((game[w] || {}).out || []).filter((p) => !p.doubt)).map((p) => p.name);
    return (game.more || []).map((m) => (m.title !== "To score" ? m : { ...m, options: m.options.filter(([name]) => !gone.some((n) => samePlayer(name, n))) })).filter((m) => m.options.length);
  }

  const esc = (s) => String(s).replace(/[<>&"`]/g, "");
  const open = new Set();
  // Under the day's games on the Today page.
  async function show(offset) {
    const el = g.document.getElementById("moreBets"); if (!el) return;
    let news = null;
    try { const r = await fetch("./team-news.json?t=" + Date.now(), { cache: "no-store" }); if (r.ok) news = await r.json(); } catch {}
    const d = new Date(); d.setDate(d.getDate() + offset);
    const list = ((news && news.games) || []).filter((x) => (x.more || []).length && new Date(x.kickoff).toDateString() === d.toDateString() && new Date(x.kickoff) > new Date());
    el.innerHTML = list.length ? `<h3 class="mini-h">More bet types</h3>` + list.map((x) => `<details class="backup" data-more="${Number(x.id)}" ${open.has(String(x.id)) ? "open" : ""}><summary>${esc(x.home.name)} v ${esc(x.away.name)}</summary>
      ${fit(x).map((m) => `<p class="mo-t">${esc(m.title)}</p><div class="mo-row">${m.options.map(([name, o]) => `<span>${esc(name)} <b>${Number(o).toFixed(2)}</b></span>`).join("")}</div>`).join("")}</details>`).join("") + `<p class="fine">Prices only, not tips. Scan your slip and the app follows these too.</p>` : "";
    el.querySelectorAll("[data-more]").forEach((x) => { x.ontoggle = () => { if (x.open) open.add(x.dataset.more); else open.delete(x.dataset.more); }; });
  }
  g.Extras = { TYPES, facts, settle, prices, fit, show };
})(globalThis);
