// "My slips": the scan button, the check-it screen and the list of scanned bets. Kept on this phone.
(function (g) {
  const SLIPS = "md_slips_v1", KEY = "md_ai_key";
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const load = () => { try { return JSON.parse(get(SLIPS)) || []; } catch { return []; } };
  const save = (list) => localStorage.setItem(SLIPS, JSON.stringify(list));
  const $ = (id) => document.getElementById(id);
  const WHAT = { team_win: "A team wins", double_chance: "A team wins or draws", draw: "Draw", over_goals: "More goals than", under_goals: "Fewer goals than", btts: "Both teams score", other: "Something else (I mark it)" };
  const busy = new Set(), failed = {};
  const SAY = { good: "✅ Looks good", doubt: "⚠️ A doubt", bad: "⛔ Looks bad" };
  const TONE = { good: "keep", doubt: "warn", bad: "skip" };

  function analysisOf(b) {
    const a = b.analysis, waiting = busy.has(b.leg);
    const body = !a ? "" : a.games.map((x, i) => (x ? `<div class="ai-line ${TONE[x.verdict]}"><b>${SAY[x.verdict]} · ${b.selections[i].match.replace(" vs ", " v ")}</b><span>For: ${x.for}</span><span>Against: ${x.against}</span>${x.source ? `<a href="${x.source}" target="_blank" rel="noopener">Source</a>` : ""}</div>` : "")).join("")
      + `<p class="fine">${a.overall} Checked ${new Date(a.at).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}. It is not a promise.</p>`;
    return `${body}${failed[b.leg] ? `<div class="hint">${failed[b.leg]}</div>` : ""}<button class="seg-btn" data-ana="${b.leg}" ${waiting ? "disabled" : ""}>${waiting ? "Searching the news… about a minute" : a ? "Check again" : "Analyse this bet"}</button>`;
  }

  // Scores looked up for this slip, shaped like the app's own results so one rule settles both.
  const extraOf = (b) => (b.scores || []).map((x, i) => {
    if (!x) return null;
    const [home, away] = b.selections[i].match.split(" vs ");
    return { home, away, status: "FINISHED", homeScore: x.home, awayScore: x.away, utcDate: b.selections[i].kickoff };
  }).filter(Boolean);
  const over = (s, b) => Date.now() - (s.kickoff ? new Date(s.kickoff).getTime() : b.leg) > 2.5 * 3600000;
  const unknown = (b) => app.betView(b, extraOf(b)).some((v, i) => !/hit|miss/.test(v.cls) && over(b.selections[i], b));

  async function lookUp(id) {
    const bet = load().find((b) => b.leg === id);
    if (!bet || busy.has(id) || !get(KEY)) return;
    busy.add(id); delete failed[id];
    save(load().map((b) => (b.leg === id ? { ...b, lookedAt: Date.now(), looks: (b.looks || 0) + 1 } : b)));
    render();
    try {
      const got = await g.Scan.results(get(KEY), bet, new Date());
      save(load().map((b) => (b.leg === id ? { ...b, scores: got.map((x, i) => x || (b.scores || [])[i] || null),
        selections: b.selections.map((s, i) => (s.type === "other" && got[i] && got[i].pick ? { ...s, decided: got[i].pick } : s)) } : b)));
    } catch (e) { failed[id] = e.message; }
    busy.delete(id); render();
  }

  function summary(list) {
    if (!list.length) return "";
    const t = g.Scan.totals(list.map((b) => ({ bet: b, result: app.effectiveResult(b, extraOf(b)).result })));
    const money = Object.entries(t.money).map(([c, n]) => `<b class="${n < 0 ? "neg" : "pos"}">${n < 0 ? "-" : "+"}${c} ${Math.abs(n).toFixed(2)}</b>`).join(" · ");
    return `<div class="res-sum"><div><b>${t.won}</b><span>won</span></div><div><b>${t.lost}</b><span>lost</span></div><div><b>${t.running}</b><span>running</span></div></div>${money ? `<p class="fine">Total won or lost: ${money}</p>` : ""}`;
  }

  async function analyse(id) {
    const bet = load().find((b) => b.leg === id);
    if (!bet || busy.has(id)) return;
    if (!get(KEY)) { note("Paste your key in Settings first."); return; }
    busy.add(id); delete failed[id]; render();
    try {
      const found = await g.Scan.analyse(get(KEY), bet, new Date());
      save(load().map((b) => (b.leg === id ? { ...b, analysis: found } : b)));   // the list may have changed meanwhile
    } catch (e) { failed[id] = e.message; }
    busy.delete(id); render();
  }

  let app = null, form = null;   // app: { effectiveResult, betView, legRows, events() }

  const money = (b, n) => `${b.currency ? b.currency + " " : ""}${n.toFixed(2)}`;
  function render() {
    const box = $("slips"); if (!box || !app) return;
    const list = load();
    box.innerHTML = summary(list) + list.map((b, i) => {
      const r = app.effectiveResult(b, extraOf(b)), views = app.betView(b, extraOf(b));
      const head = r.result === "won" ? `<span class="pill won">Won ${money(b, b.stake * b.odds)}</span>` : r.result === "lost" ? `<span class="pill lost">Lost ${money(b, b.stake)}</span>` : `<span class="pill pending">Running</span>`;
      return `<article class="plan"><div class="pend-head"><b>${views.length === 1 ? views[0].game : views.length + " games"}</b>${head}</div>
        <div class="pend-money">Stake ${money(b, b.stake)} at ${b.odds.toFixed(2)} · returns ${money(b, b.stake * b.odds)}</div>
        ${app.legRows(views)}
        ${r.result === "pending" || b.analysis ? analysisOf(b) : ""}
        ${r.result === "pending" && unknown(b) ? `<button class="seg-btn" data-res="${b.leg}" ${busy.has(b.leg) ? "disabled" : ""}>${busy.has(b.leg) ? "Looking…" : "Get the result"}</button>` : ""}
        <div class="pend-hand">${r.result === "pending" ? `<button class="link-btn inline" data-slip="${i}|won">I won</button> · <button class="link-btn inline" data-slip="${i}|lost">I lost</button> · ` : ""}<button class="link-btn inline" data-slip="${i}|remove">Remove</button></div></article>`;
    }).join("");
    box.querySelectorAll("[data-res]").forEach((x) => { x.onclick = () => lookUp(+x.dataset.res); });
    // finished games the app has no score for are looked up by itself: at most 3 times a slip, 3 hours apart
    const due = get(KEY) && list.find((b) => !busy.has(b.leg) && (b.looks || 0) < 3 && Date.now() - (b.lookedAt || 0) > 3 * 3600000 && app.effectiveResult(b, extraOf(b)).result === "pending" && unknown(b));
    if (due) setTimeout(() => lookUp(due.leg), 0);
    box.querySelectorAll("[data-ana]").forEach((x) => { x.onclick = () => analyse(+x.dataset.ana); });
    box.querySelectorAll("[data-slip]").forEach((x) => { x.onclick = () => {
      const [i, what] = x.dataset.slip.split("|"), l = load(), b = l[i];
      if (!b) return;
      if (what === "remove") { if (!confirm("Remove this slip?")) return; l.splice(i, 1); }
      else { if (!confirm("Mark this slip as " + what.toUpperCase() + "?")) return; b.result = what; b.returnAmount = what === "won" ? b.stake * b.odds : 0; }
      save(l); render();
    }; });
  }

  const note = (text) => { $("scanNote").textContent = text; $("scanNote").hidden = !text; };

  // Phone photos are large; 1600 px is plenty to read a slip and costs less.
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.85).split(",")[1];
    } finally { URL.revokeObjectURL(url); }
  }

  // The slip often has no kick-off time: take it from the app's own fixtures when the two teams are there.
  function withKickoff(game) {
    const T = g.Teams, same = (a, b) => T.key(a) === T.key(b);
    const e = app.events().find((x) => same(x.home, game.home) && same(x.away, game.away));
    return { ...game, kickoff: game.kickoff || (e && e.commence) || null };
  }
  const pad = (n) => String(n).padStart(2, "0");
  const local = (iso) => { const d = new Date(iso); return iso && !isNaN(d) ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` : ""; };

  function check() {
    const c = g.Scan.clean;
    $("scanCheck").innerHTML = `<article class="plan"><div class="pend-head"><b>Check what I read</b></div>
      ${form.games.map((x, i) => `<div class="sc-game">
        <div class="sc-two"><label>Home<input class="inp" data-f="${i}.home" value="${c(x.home)}"></label><label>Away<input class="inp" data-f="${i}.away" value="${c(x.away)}"></label></div>
        <label>Your pick<input class="inp" data-f="${i}.pick" value="${c(x.pick)}"></label>
        <div class="sc-two"><label>Kind<select class="inp" data-f="${i}.type">${g.Scan.TYPES.map((t) => `<option value="${t}" ${t === x.type ? "selected" : ""}>${WHAT[t]}</option>`).join("")}</select></label>
        <label>Team or goals<input class="inp" data-f="${i}.${/over|under/.test(x.type) ? "line" : "team"}" value="${c(/over|under/.test(x.type) ? x.line : x.team)}"></label></div>
        <label>Kick-off<input class="inp" type="datetime-local" data-f="${i}.kickoff" value="${local(x.kickoff)}"></label></div>`).join("")}
      <div class="sc-two"><label>Stake<input class="inp" inputmode="decimal" data-f="stake" value="${c(form.stake)}"></label><label>Total odds<input class="inp" inputmode="decimal" data-f="odds" value="${c(form.odds)}"></label></div>
      <button class="place-btn" id="scanSave">Looks right, save</button><button class="link-btn" id="scanCancel">Cancel</button></article>`;
    $("scanCheck").querySelectorAll("[data-f]").forEach((el) => { el.onchange = () => {
      const [a, b] = el.dataset.f.split(".");
      if (!b) form[a] = el.value.replace(",", ".");
      else form.games[a][b] = b === "kickoff" ? (el.value ? new Date(el.value).toISOString() : null) : b === "line" ? el.value.replace(",", ".") : el.value;
      if (b === "type") check();
    }; });
    $("scanCancel").onclick = () => { form = null; $("scanCheck").innerHTML = ""; };
    $("scanSave").onclick = () => {
      if (!(Number(form.stake) > 0) || !(Number(form.odds) > 1)) { alert("Fill in the stake and the total odds."); return; }
      const bet = g.Scan.toBet(form);
      save([bet, ...load()]); form = null; $("scanCheck").innerHTML = ""; render(); analyse(bet.leg);
    };
  }

  async function scan(file) {
    note("Reading your slip…"); $("scanCheck").innerHTML = "";
    try {
      const now = new Date();
      const slip = await g.Scan.read(get(KEY), await shrink(file), now.toISOString().slice(0, 10));
      const odds = slip.total_odds || (slip.games.every((x) => x.odds) ? Math.round(slip.games.reduce((a, x) => a * x.odds, 1) * 100) / 100 : null);
      form = { games: slip.games.map(withKickoff), stake: slip.stake, odds, currency: slip.currency };
      note(""); check();
    } catch (e) { note(e.message); }
  }

  function start(deps) {
    app = deps;
    $("scanBtn").onclick = () => {
      if (!get(KEY)) { $("keyHere").hidden = false; $("aiKey2").focus(); return; }
      $("scanFile").value = ""; $("scanFile").click();
    };
    $("scanFile").onchange = () => { const f = $("scanFile").files[0]; if (f) scan(f); };
    const state = () => { $("aiState").textContent = get(KEY) ? "A key is saved on this phone." : "No key yet."; };
    $("aiSave").onclick = () => { const v = $("aiKey").value.trim(); if (!v) return; localStorage.setItem(KEY, v); $("aiKey").value = ""; note(""); state(); };
    $("aiForget").onclick = () => { localStorage.removeItem(KEY); state(); };
    $("aiSave2").onclick = () => { const v = $("aiKey2").value.trim(); if (!v) return; localStorage.setItem(KEY, v); $("aiKey2").value = ""; $("keyHere").hidden = true; state(); $("scanFile").value = ""; $("scanFile").click(); };
    state(); render();
  }
  g.Slips = { start, render };
})(globalThis);
