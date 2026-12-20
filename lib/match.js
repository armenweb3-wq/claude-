// The live match screen: minute, goals, cards, numbers and line-ups of one game, read from ESPN while it is open.
(function (g) {
  const URL = "https://site.web.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=";
  const safe = (s) => String(s == null ? "" : s).replace(/[<>&"`]/g, "").slice(0, 80);
  const ICONS = [[/own-goal|goal|penalty---scored/, "⚽"], [/yellow-red|red-card/, "🟥"], [/yellow-card/, "🟨"], [/substitution/, "🔁"], [/penalty/, "❌"]];
  const STATS = [["possessionPct", "Possession %"], ["totalShots", "Shots"], ["shotsOnTarget", "On target"], ["wonCorners", "Corners"], ["foulsCommitted", "Fouls"], ["yellowCards", "Yellow cards"], ["redCards", "Red cards"]];

  function parse(data) {
    const c = (((data || {}).header || {}).competitions || [])[0];
    const side = (w) => ((c && c.competitors) || []).find((x) => x.homeAway === w);
    const h = side("home"), a = side("away");
    if (!h || !a) return null;
    const st = c.status || {}, type = st.type || {};
    const one = (x) => ({ id: String((x.team || {}).id || x.id), name: safe((x.team || {}).displayName), score: type.state === "pre" ? "" : safe(x.score) });
    const home = one(h), away = one(a);
    const events = (data.keyEvents || []).map((e) => {
      const kind = String((e.type || {}).type || ""), icon = (ICONS.find(([re]) => re.test(kind)) || [])[1];
      if (!icon) return null;
      const who = (e.participants || []).map((p) => safe((p.athlete || {}).displayName)).filter(Boolean);
      return { icon, at: safe((e.clock || {}).displayValue), home: String((e.team || {}).id) === home.id,
        who: icon === "🔁" && who[1] ? who[0] + " for " + who[1] : who[0] || safe(e.shortText) };
    }).filter(Boolean).reverse();   // newest first
    const teams = ((data.boxscore || {}).teams || []);
    const statOf = (id, name) => { const t = teams.find((x) => String((x.team || {}).id) === id); const s = t && (t.statistics || []).find((x) => x.name === name); return s ? safe(s.displayValue) : null; };
    const stats = STATS.map(([k, label]) => ({ label, home: statOf(home.id, k), away: statOf(away.id, k) })).filter((s) => s.home !== null && s.away !== null);
    const lineups = [home, away].map((t) => {
      const r = (data.rosters || []).find((x) => String((x.team || {}).id) === t.id);
      return { name: t.name, formation: safe(r && r.formation), players: ((r && r.roster) || []).filter((p) => p.starter).map((p) => (safe(p.jersey) + " " + safe((p.athlete || {}).shortName || (p.athlete || {}).displayName)).trim()) };
    }).filter((l) => l.players.length);
    const now = type.name === "STATUS_HALFTIME" ? "Half time" : type.state === "in" ? "Live " + safe(st.displayClock) : type.state === "post" ? "Full time" : "Not started";
    return { home, away, now, over: type.state === "post", events, stats, lineups };
  }

  function view(m) {
    return `<p class="m-now ${/^Live/.test(m.now) ? "on" : ""}">${m.now}</p>
      <div class="m-score"><span>${m.home.name}</span><b>${m.home.score} – ${m.away.score}</b><span>${m.away.name}</span></div>
      ${m.events.length ? m.events.map((e) => `<div class="m-ev ${e.home ? "" : "away"}"><i>${e.at}</i><span>${e.icon} ${e.who}</span></div>`).join("") : `<p class="fine">No goals or cards yet.</p>`}
      ${m.stats.length ? `<h4>Numbers</h4>` + m.stats.map((s) => `<div class="m-stat"><b>${s.home}</b><span>${s.label}</span><b>${s.away}</b></div>`).join("") : ""}
      ${m.lineups.length ? `<h4>Line-ups</h4><div class="m-teams">${m.lineups.map((l) => `<div><b>${l.name}${l.formation ? " · " + l.formation : ""}</b>${l.players.map((p) => `<span>${p}</span>`).join("")}</div>`).join("")}</div>` : ""}`;
  }

  let shown = null, timer = null;
  function close() { shown = null; clearInterval(timer); const p = document.getElementById("matchSheet"); if (p) p.hidden = true; }
  async function load(id) {
    let m = null;
    try { const r = await fetch(URL + id, { cache: "no-store" }); if (r.ok) m = parse(await r.json()); } catch {}
    if (shown !== id) return;
    const body = document.getElementById("matchBody");
    if (m) { body.innerHTML = view(m); if (m.over) clearInterval(timer); }
    else if (!body.querySelector(".m-score")) body.innerHTML = `<p>Couldn't get this match. It will try again.</p>`;   // keep the last good picture
  }
  function open(id) {
    const pop = document.getElementById("matchSheet");
    shown = id; clearInterval(timer);
    pop.innerHTML = `<div class="mb-pop" role="dialog"><div id="matchBody"><p>Loading the match…</p></div><button class="mb-act" data-shut>Close</button></div>`;
    pop.hidden = false;
    pop.onclick = (e) => { if (e.target === pop || e.target.closest("[data-shut]")) close(); };
    timer = setInterval(() => { if (!document.hidden) load(id); }, 30000);
    load(id);
  }
  if (g.document) g.document.addEventListener("click", (e) => { const x = e.target.closest && e.target.closest("[data-match]"); if (x && /^\d+$/.test(x.dataset.match)) open(x.dataset.match); });
  g.Match = { parse, open, close };
})(globalThis);
