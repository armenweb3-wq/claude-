// "My bets": one list of scanned slips and plan bets, the scan button and the check-it screen. Kept on this phone.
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

  const cur = () => "€";   // euros always
  const money = (c, n) => `${cur(c)}${Math.abs(n).toFixed(2)}`;
  const signed = (c, n) => (n < 0 ? "-" : "+") + money(c, n);
  const day = (t) => new Date(t).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  const when = (t) => new Date(t).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
  // What you chose not to see. Hidden bets still count in the totals; nothing is deleted.
  const HID = "md_hidden_v1", SHOW = "md_show_v1";
  const read = (k, d) => { try { return JSON.parse(get(k)) || d; } catch { return d; } };
  const hidden = () => new Set(read(HID, []));
  const setHidden = (set) => localStorage.setItem(HID, JSON.stringify([...set]));
  let showHidden = false;
  // The switches in Settings: everything shows until you turn it off.
  function applyShow() {
    const off = read(SHOW, {});
    document.querySelectorAll("[data-part]").forEach((x) => x.classList.toggle("off", !!off[x.dataset.part]));
    document.querySelectorAll("[data-show]").forEach((x) => {
      x.checked = !off[x.dataset.show];
      x.onchange = () => { const next = read(SHOW, {}); next[x.dataset.show] = !x.checked; localStorage.setItem(SHOW, JSON.stringify(next)); applyShow(); };
    });
  }
  let filter = "all";
  const open = new Set();

  // Every bet of yours, scanned or from a plan, in one shape.
  function rows() {
    const scanned = load().map((b) => {
      const extra = extraOf(b);
      return { id: "s" + b.leg, slip: b, bet: b, cur: b.currency, result: app.effectiveResult(b, extra).result, views: app.betView(b, extra), at: b.leg };
    });
    const planned = app.planBets().map((x) => ({ id: "p" + x.stake + "-" + x.bet.leg, plan: x, bet: x.bet, cur: "EUR", result: x.result, views: app.betView(x.bet), at: Date.parse((x.bet.date || "") + "T12:00:00") || 0 }));
    const rank = (r) => (r.result === "pending" ? 0 : 1);
    return [...scanned, ...planned].sort((a, b) => rank(a) - rank(b) || b.at - a.at);
  }

  function top(list) {
    const t = g.Scan.totals(list.map((r) => ({ bet: { stake: r.bet.stake, odds: r.bet.odds, currency: cur(r.cur) }, result: r.result })));
    const sums = Object.entries(t.money);
    const big = sums.length ? sums.map(([c, n]) => `<span class="mb-big ${n < 0 ? "neg" : "pos"}">${n < 0 ? "-" : "+"}${c}${Math.abs(n).toFixed(2)}</span>`).join(" ") : `<span class="mb-big">€0.00</span>`;
    return `<div class="mb-total" data-part="total">${big}<small>${t.won} won · ${t.lost} lost · ${t.running} running</small></div>`;
  }

  const plansBar = () => `<div class="mb-plans" data-part="plans">${app.plans().map((p) => `<button data-plan="${p.stake}" data-do="${p.lost ? "reset" : p.pending ? "show" : "choose"}"><b>€${p.stake} plan</b><span>${money("EUR", p.bank)}${p.won ? " · " + p.won + " in a row" : ""}</span><i>${p.lost ? "Lost · start again" : p.pending ? "Running" : "Choose a bet"}</i></button>`).join("")}</div>`;

  // The opened bet: one line on how far it is, then each game once, in playing order.
  const open_ = (v) => v.cls !== "hit" && v.cls !== "miss";
  function games(r) {
    const v = [...r.views].sort((a, b) => String(a.kick || "z").localeCompare(String(b.kick || "z")));
    const won = v.filter((x) => x.cls === "hit").length, lost = v.filter((x) => x.cls === "miss").length, left = v.filter(open_);
    const head = r.result === "won" ? "All won" : r.result === "lost" || lost ? `Lost · ${won} of ${v.length} came in` : `${won} of ${v.length} won · ${left.length} to go`;
    const next = r.result === "pending" && !lost ? left.find((x) => x.live) || left[0] : null;
    const row = (x) => {
      const state = x.cls === "wait" && x.kick && new Date(x.kick) > Date.now() ? when(x.kick) : x.chip;
      const tag = x === next ? `<i class="mb-tag">${x.live ? "Now" : left.length === 1 ? "Last one" : "Next"}</i>` : "";
      return `<div class="mb-game ${x.cls}${x === next ? " next" : ""}"><span class="pdot"></span><div><b>${(x.logos || []).map(app.badge).join("")}${x.game}</b><small>${open_(x) && !lost ? "Needs: " + x.need : "Pick: " + x.label}</small></div><em>${tag}${state}</em></div>`;
    };
    return `<div class="mb-steps">${v.map((x) => `<i class="${x.cls}"></i>`).join("")}</div><div class="mb-sum"><b>${head}</b><span>${money(r.cur, r.bet.stake)} at ${r.bet.odds.toFixed(2)} → ${money(r.cur, r.bet.stake * r.bet.odds)}</span></div>${v.map(row).join("")}`;
  }

  function detail(r) {
    const b = r.bet, waiting = r.result === "pending";
    const mine = waiting ? `<button data-mark="${r.id}|won">I won</button><button data-mark="${r.id}|lost">I lost</button>` : "";
    const acts = `<div class="mb-acts">${mine}<button data-hide="${r.id}">${hidden().has(r.id) ? "Unhide" : "Hide"}</button><button data-mark="${r.id}|remove">Remove</button></div>`;
    if (r.plan) return games(r) + acts;
    return `${games(r)}${waiting || b.analysis ? analysisOf(b) : ""}
      ${waiting && unknown(b) ? `<button class="seg-btn" data-res="${b.leg}" ${busy.has(b.leg) ? "disabled" : ""}>${busy.has(b.leg) ? "Looking…" : "Get the result"}</button>` : ""}
      ${acts}`;
  }

  function line(r) {
    const b = r.bet, v = r.views, done = r.result !== "pending";
    const title = v.length === 1 ? v[0].game : v.length + " games";
    const won = v.filter((x) => x.cls === "hit").length, kick = v.map((x) => x.kick).filter(Boolean).sort()[0];
    const worst = b.analysis && !done ? (b.analysis.games.some((x) => x && x.verdict === "bad") ? " · AI: looks bad" : b.analysis.games.some((x) => x && x.verdict === "doubt") ? " · AI: a doubt" : " · AI: looks good") : "";
    const sub = [money(r.cur, b.stake), done ? day(r.at) : kick && new Date(kick) > Date.now() ? when(kick) : "", !done && v.length > 1 ? `${won} of ${v.length} won, ${v.length - won - v.filter((x) => x.cls === "miss").length} to go` : "", r.plan ? `€${r.plan.stake} plan` : ""].filter(Boolean).join(" · ") + worst;
    const amount = r.result === "won" ? signed(r.cur, b.stake * (b.odds - 1)) : r.result === "lost" ? signed(r.cur, -b.stake) : money(r.cur, b.stake * b.odds);
    const tone = r.result === "won" ? "w" : r.result === "lost" ? "l" : "p", isOpen = open.has(r.id);
    return `<div class="mb-bet ${tone}"><button class="mb-line" data-open="${r.id}" aria-expanded="${isOpen}"><span class="mb-dot"></span><span class="mb-what"><b>${title}</b><small>${sub}</small></span><em>${amount}</em></button>${isOpen ? `<div class="mb-detail">${detail(r)}</div>` : ""}</div>`;
  }

  function render() {
    const box = $("slips"); if (!box || !app) return;
    const all = rows(), match = { all: () => true, running: (r) => r.result === "pending", won: (r) => r.result === "won", lost: (r) => r.result === "lost" };
    const hid = hidden(), inTab = all.filter(match[filter]), tucked = inTab.filter((r) => hid.has(r.id)).length;
    const list = showHidden ? inTab : inTab.filter((r) => !hid.has(r.id));
    const finished = list.filter((r) => r.result !== "pending" && !hid.has(r.id));
    const tidy = (tucked ? `<button class="link-btn inline" data-peek>${showHidden ? "Put hidden away" : "Show " + tucked + " hidden"}</button>` : "")
      + (finished.length ? `<button class="link-btn inline" data-sweep>Hide finished (${finished.length})</button>` : "");
    $("moneyTop").innerHTML = top(all);
    box.innerHTML = plansBar() + `<div class="mb-filters">${[["all", "All"], ["running", "Running"], ["won", "Won"], ["lost", "Lost"]].map(([k, n]) => `<button class="${k === filter ? "on" : ""}" data-filter="${k}">${n}</button>`).join("")}</div>`
      + (list.length ? list.map(line).join("") + `<p class="fine">Tap a bet to see each game.</p>` : `<div class="hint">${tucked ? "Everything here is hidden." : all.length ? "No bets here." : "No bets yet. Scan a slip, or choose a bet for a plan."}</div>`)
      + `<div class="mb-tidy">${tidy}</div>`;
    applyShow();
    const on = (sel, fn) => box.querySelectorAll(sel).forEach((x) => { x.onclick = () => fn(x); });
    on("[data-filter]", (x) => { filter = x.dataset.filter; render(); });
    on("[data-open]", (x) => { const id = x.dataset.open; if (!open.delete(id)) open.add(id); render(); });
    on("[data-hide]", (x) => { const h = hidden(), id = x.dataset.hide; if (!h.delete(id)) { h.add(id); open.delete(id); } setHidden(h); render(); });
    on("[data-peek]", () => { showHidden = !showHidden; render(); });
    on("[data-sweep]", () => { const h = hidden(); finished.forEach((r) => h.add(r.id)); setHidden(h); render(); });
    on("[data-res]", (x) => lookUp(+x.dataset.res));
    on("[data-ana]", (x) => analyse(+x.dataset.ana));
    on("[data-plan]", (x) => {
      const stake = +x.dataset.plan, what = x.dataset.do;
      if (what === "choose") app.choose(stake);
      else if (what === "reset") { if (confirm("Start this plan again? Its bets are cleared from this list.")) app.reset(stake); }
      else { const r = all.find((y) => y.plan && y.plan.stake === stake && y.result === "pending"); if (r) { open.add(r.id); filter = "all"; render(); } }
    });
    on("[data-mark]", (x) => {
      const [id, what] = x.dataset.mark.split("|"), r = all.find((y) => y.id === id);
      if (!r) return;
      if (!confirm(what === "remove" ? "Remove this bet?" : "Mark this bet as " + what.toUpperCase() + "?")) return;
      if (r.plan) { app.hand(r.plan.stake, what === "remove" ? "remove:" + r.bet.leg : what); return; }
      const next = what === "remove" ? load().filter((b) => b.leg !== r.bet.leg) : load().map((b) => (b.leg === r.bet.leg ? { ...b, result: what, returnAmount: what === "won" ? b.stake * b.odds : 0 } : b));
      save(next); render();
    });
    // finished games the app has no score for are looked up by itself: at most 3 times a slip, 3 hours apart
    const due = get(KEY) && all.find((r) => r.slip && r.result === "pending" && !busy.has(r.slip.leg) && (r.slip.looks || 0) < 3 && Date.now() - (r.slip.lookedAt || 0) > 3 * 3600000 && unknown(r.slip));
    if (due) setTimeout(() => lookUp(due.slip.leg), 0);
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
      save([bet, ...load()]); form = null; $("scanCheck").innerHTML = ""; open.add("s" + bet.leg); filter = "all"; render(); analyse(bet.leg);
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
    if (read(SHOW, {}).today) { const mine = document.querySelector(".tab[data-view='plans']"); if (mine) mine.click(); }
  }
  g.Slips = { start, render };
})(globalThis);
