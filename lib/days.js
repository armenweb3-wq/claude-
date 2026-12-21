// The Days page: one day at a time. Your scanned bets, then our picks with won or lost first, then every game of that day.
(function (g) {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const key = (d) => { const x = new Date(d); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
  const words = (s) => s.type === "over_goals" ? Math.ceil(s.line) + " or more goals" : s.type === "under_goals" ? Math.floor(s.line) + " or fewer goals" : s.label;

  // Every pick we made: what Telegram sent, and the AI runs (current and earlier). The same pick from two places is one card.
  function collect(state, tracks) {
    const out = new Map();
    const add = (b, legs, result, odds, from) => {
      if (!b.kickoff && !(legs[0] || {}).kickoff && !b.date) return;
      const kickoff = legs.length === 1 ? legs[0].kickoff || b.kickoff || b.date + "T12:00:00Z" : b.kickoff || legs.map((l) => l.kickoff).sort().pop();
      const id = key(kickoff) + "|" + legs.map((l) => String(l.match || b.match).split(" vs ").map((t) => (g.Teams ? g.Teams.key(t) : t)).join("-") + ":" + words(l)).join("+");
      const had = out.get(id);
      if (had) { if (!had.from.includes(from)) had.from.push(from); if (!had.result) had.result = result; return; }
      out.set(id, { day: key(kickoff), kickoff, odds, result, from: [from], legs: legs.map((l) => ({ match: l.match || b.match, bet: words(l), sel: l, kickoff: l.kickoff || b.kickoff })) });
    };
    const done = (r) => (r === "won" || r === "lost" || r === "void" ? r : null);
    const st = state || {};
    Object.values(st.signals || {}).forEach((s) => add({}, s.legs, done(s.result), s.odds, "Telegram"));
    const pk = st.packageRun || {};
    (pk.history || []).flatMap((r) => r.bets || []).concat(pk.bets || []).forEach((b) => add(b, b.selections, done(b.result), b.odds, "AI games together"));
    tracks.forEach(([name, t]) => ((t && t.history) || []).flatMap((r) => r.bets || []).concat((t && t.bets) || []).forEach((b) => add(b, b.selections, done(b.result), b.odds, name)));
    return [...out.values()].sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff));
  }

  const WORD = { won: "✅ Won", lost: "❌ Lost", void: "➖ Not counted" };
  const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const stateOf = (m) => m.status === "TIMED" ? "" : m.status === "IN_PLAY" || m.status === "PAUSED" ? "LIVE " + (m.minute || "") : m.status === "OFF" ? "Off" : "FT";

  let offset = 0, picks = [], games = null, shown = 0, find = "";
  const known = {};   // games already read, so a day is never blanked while it is read again
  const dayOf = () => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + offset); return d; };

  function gameRows() {
    if (!games) return `<p class="fine">Loading the games…</p>`;
    const q = find.toLowerCase();
    const list = games.filter((m) => !q || (m.home + " " + m.away).toLowerCase().includes(q));
    const ours = (m) => picks.some((p) => p.day === key(dayOf()) && p.legs.some((l) => g.Teams && g.Teams.findMatch(l.match, [m], l.kickoff)));
    return list.map((m) => `<div class="d-row" ${m.status !== "TIMED" && m.id ? `data-match="${m.id}"` : ""}><span>${time(m.utcDate)}</span><span>${ours(m) ? "⭐ " : ""}${esc(m.home)} v ${esc(m.away)}</span><span>${m.status === "TIMED" ? "" : `<b>${m.homeScore}–${m.awayScore}</b> ${esc(stateOf(m))}`}</span></div>`).join("") || `<p class="fine">No games found.</p>`;
  }

  function slipCards(day) {
    const list = g.Slips && g.Slips.onDay ? g.Slips.onDay(day, games) : [];
    return `<h2>Your scanned bets</h2>` + (list.map((b) => { const won = b.games.filter((x) => x.state === "hit").length;
      return `<div class="d-card ${b.result === "won" ? "won" : b.result === "lost" ? "lost" : ""}"><div class="d-top"><span>${won} of ${b.games.length} games won</span><span>${WORD[b.result] || "⏳ Waiting"}</span></div>
        ${b.games.map((x) => `<div class="d-sub">${x.state === "hit" ? "✅" : x.state === "miss" ? "❌" : "⏳"} ${esc(String(x.match).replace(" vs ", " v "))} · <b>${esc(x.bet)}</b></div>`).join("")}
        <div class="d-sub">€${Number(b.stake).toFixed(2)} at ${Number(b.odds).toFixed(2)} · returns €${(b.stake * b.odds).toFixed(2)}</div></div>`; }).join("") || `<p class="fine">No scanned bet has a game on this day.</p>`);
  }

  function render() {
    const el = g.document.getElementById("days");
    const typing = g.document.activeElement && g.document.activeElement.id === "dFind";
    const day = key(dayOf()), mine = picks.filter((p) => p.day === day);
    const n = (r) => mine.filter((p) => p.result === r).length;
    const name = offset === 0 ? "Today" : offset === -1 ? "Yesterday" : offset === 1 ? "Tomorrow" : "";
    el.innerHTML = `<div class="d-nav"><button data-step="-1" aria-label="Day before">‹</button><b>${name ? name + " · " : ""}${dayOf().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</b><button data-step="1" aria-label="Day after">›</button></div>
      ${slipCards(day)}
      <h2>Our picks${mine.length ? ` · ${n("won")} won · ${n("lost")} lost · ${mine.filter((p) => !p.result).length} waiting` : ""}</h2>
      ${mine.map((p) => `<div class="d-card ${p.result || ""}"><div class="d-top"><span>${p.legs.length > 1 ? p.legs.length + " games together" : esc(p.legs[0].match.replace(" vs ", " v "))}</span><span>${WORD[p.result] || "⏳ " + time(p.kickoff)}</span></div>
        ${p.legs.map((l) => { const m = games && g.Teams && g.Teams.findMatch(l.match, games, l.kickoff); const score = m && m.status !== "TIMED" ? ` · ${m.homeScore}–${m.awayScore} ${stateOf(m)}` : ""; return `<div class="d-sub">${p.legs.length > 1 ? esc(l.match.replace(" vs ", " v ")) + ": " : ""}Bet: <b>${esc(l.bet)}</b>${esc(score)}</div>`; }).join("")}
        <div class="d-sub">Odds ${Number(p.odds).toFixed(2)} · ${esc(p.from.join(", "))}</div></div>`).join("") || `<p class="fine">No picks on this day.</p>`}
      <h2>All games${games ? " · " + games.length : ""}</h2><input id="dFind" type="search" placeholder="Find a team" value="${esc(find)}"><div id="dGames">${gameRows()}</div>`;
    el.querySelectorAll("[data-step]").forEach((b) => { b.onclick = () => { offset += +b.dataset.step; load(); }; });
    if (typing) { const box = el.querySelector("#dFind"); box.focus(); box.setSelectionRange(find.length, find.length); }
    el.querySelector("#dFind").oninput = (e) => { find = e.target.value; el.querySelector("#dGames").innerHTML = gameRows(); };
  }

  async function load() {
    const mine = ++shown, d = dayOf(), day = key(d);
    games = known[day] || null; render();
    const get = async (f) => { try { const r = await fetch("./" + f + "?t=" + Date.now(), { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; } };
    const [st, a, b, c] = await Promise.all(["telegram-state.json", "ai-track.json", "ai2-track.json", "ai3-track.json"].map(get));
    if (mine !== shown) return;
    picks = collect(st, [["AI run", a], ["AI run 2.0", b], ["Pro", c]]); render();
    try {
      const list = await read(d);
      if (mine !== shown) return;
      games = list;
      render();
    } catch { if (mine === shown && !games) g.document.querySelector("#dGames").innerHTML = `<p class="fine">Couldn't get the games. Tap the day arrows to try again.</p>`; }
  }

  // Every game of a day under the picks on the Today page, good bet or not.
  let tOff = 0, tAsked = 0;
  async function today(n) {
    const el = g.document.getElementById("dayGames"); if (!el) return;
    if (n !== tOff) tAsked = 0;
    tOff = n;
    const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n);
    const day = key(d);
    const draw = () => {
      if (tOff !== n) return;
      const list = known[day];
      el.innerHTML = `<h3 class="mini-h">All games ${n === 0 ? "today" : "this day"}${list ? " · " + list.length : ""}</h3>` + (!list ? `<p class="fine">Loading the games…</p>` : list.map((m) => `<div class="d-row" ${m.status !== "TIMED" && m.id ? `data-match="${m.id}"` : ""}><span>${time(m.utcDate)}</span><span>${esc(m.home)} v ${esc(m.away)}</span><span>${m.status === "TIMED" ? "" : `<b>${m.homeScore}–${m.awayScore}</b> ${esc(stateOf(m))}`}</span></div>`).join("") || `<p class="fine">No games on this day.</p>`);
    };
    draw();
    if (Date.now() - tAsked < 30000) return;
    tAsked = Date.now();
    try { await read(d); draw(); } catch { tAsked = 0; if (!known[day]) el.innerHTML = `<p class="fine">Couldn't get the games. Tap ⟳ to try again.</p>`; }
  }
  // the score service files late games under the day before, so both are asked
  async function read(d) {
    const day = key(d), before = new Date(d); before.setDate(before.getDate() - 1);
    const lists = await Promise.all([before, d].map((x) => g.Live.read(null, key(x).replace(/-/g, ""), true)));
    const seen = new Map(lists.flat().filter((m) => key(m.utcDate) === day).map((m) => [m.id || m.home + m.utcDate, m]));
    return (known[day] = [...seen.values()].sort((x, y) => new Date(x.utcDate) - new Date(y.utcDate)));
  }
  if (g.document) setInterval(() => { const v = g.document.getElementById("view-picks"); if (v && v.classList.contains("active") && !g.document.hidden) today(tOff); }, 40000);

  if (g.document) g.document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest('[data-view="days"]')) load(); });
  // while the page is open, the running minute and scores move by themselves
  if (g.document) setInterval(() => { const v = g.document.getElementById("view-days"); if (v && v.classList.contains("active") && !g.document.hidden) load(); }, 40000);
  g.Days = { collect, today };
})(globalThis);
