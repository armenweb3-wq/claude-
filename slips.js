// "My bets": one list of scanned slips and plan bets, the scan button and the check-it screen. Kept on this phone.
(function (g) {
  const SLIPS = "md_slips_v1", KEY = "md_ai_key";
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const load = () => { try { return JSON.parse(get(SLIPS)) || []; } catch { return []; } };
  const save = (list) => localStorage.setItem(SLIPS, JSON.stringify(list));
  const $ = (id) => document.getElementById(id);
  const WHAT = { team_win: "A team wins", double_chance: "A team wins or draws", draw: "Draw", over_goals: "More goals than", under_goals: "Fewer goals than", btts: "Both teams score", other: "Something else (I mark it)", corners_over: "Corners over", corners_under: "Corners under", cards_over: "Cards over", cards_under: "Cards under", yellows_over: "Yellow cards over", yellows_under: "Yellow cards under", scorer: "Player to score" };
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
    if (!x || Date.now() - new Date(b.selections[i].kickoff || b.leg).getTime() < 105 * 60000) return null;   // too early to be a final score
    const [home, away] = b.selections[i].match.split(" vs ");
    return { home, away, status: "FINISHED", guess: true, homeScore: x.home, awayScore: x.away, utcDate: b.selections[i].kickoff };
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
      const read = async (u) => { try { const r = await fetch(u + "?t=" + Date.now(), { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; } };
      const [analysis, news] = await Promise.all([read("./analysis.json"), read("./team-news.json")]);
      const found = await g.Scan.analyse(get(KEY), bet, new Date(), undefined, { analysis, news });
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
  const HID = "md_hidden_v1";
  const read = (k, d) => { try { return JSON.parse(get(k)) || d; } catch { return d; } };
  const hidden = () => new Set(read(HID, []));
  const setHidden = (set) => localStorage.setItem(HID, JSON.stringify([...set]));
  let filter = "running", sheet = null;
  const opened = new Set();   // bets you tapped open   // sheet: the pop-up that is open, { id, game }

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
    return `<div class="mb-total">${big}<small>${t.won} won · ${t.lost} lost · ${t.running} running</small></div>`;
  }

  const plansBar = () => `<div class="mb-plans">${app.plans().map((p) => `<button data-plan="${p.stake}" data-do="${p.lost ? "reset" : p.pending ? "show" : "choose"}"><b>€${p.stake} plan</b><span>${money("EUR", p.bank)}${p.won ? " · " + p.won + " in a row" : ""}</span><i>${p.lost ? "Lost · start again" : p.pending ? "Running" : "Choose a bet"}</i></button>`).join("")}</div>`;

  const still = (v) => v.cls !== "hit" && v.cls !== "miss";
  const ICON = { hit: "✅", miss: "❌", live: "⏳", man: "❔", nf: "❔" };
  const inOrder = (r) => r.views.map((v, i) => ({ ...v, i })).sort((a, b) => String(a.kick || "z").localeCompare(String(b.kick || "z")));

  // One game: a round mark, the two teams, the score, and what you still need.
  const liveLabel = (v) => (v.minute === "HT" ? "Half time" : ("Live " + (v.minute || "")).trim());
  function gameRow(r, v) {
    const soon = v.kick && new Date(v.kick) > Date.now();
    const kind = v.cls === "hit" || v.cls === "miss" || v.cls === "live" ? v.cls : v.cls === "man" || v.cls === "nf" ? "man" : "wait";
    const mark = { hit: "✓", miss: "✕", live: "", man: "?", wait: "" }[kind];
    const right = v.score ? `<em>${v.score.replace("-", " – ")}</em>` : soon ? `<em class="time">${when(v.kick)}</em>` : "";
    const started = v.kick && new Date(v.kick) <= Date.now();
    const time = started && v.found ? `<small class="mb-when">Kick-off ${when(v.kick)}</small>` : "";
    const lost = !v.found && (started || !v.kick) && still(v) ? `<small class="mb-when">No live score found for this game</small>` : "";
    const goals = v.goals.map((x) => `<small class="mb-goal">⚽ ${x.at} ${x.score.replace("-", "–")} ${x.who}</small>`).join("");
    const under = !still(v) ? (v.cls === "hit" ? "Won · " : "Lost · ") + v.label : r.result !== "pending" ? (kind === "man" || kind === "wait" ? (v.found ? v.chip : "Result not found") : "") : kind === "man" ? v.chip : "Needs " + v.need;
    return `<button class="mb-game ${kind}" data-game="${r.id}|${v.i}"><span class="mb-mark">${mark}</span><span class="mb-teams"><b>${v.game}</b>${under ? `<small>${under}</small>` : ""}${goals}${time}${lost}</span>${kind === "live" ? `<span class="mb-score"><i>${liveLabel(v)}</i>${right}</span>` : `<span class="mb-score">${right}</span>`}</button>`;
  }

  const oddsLine = (odds, games) => { const c = g.Scan.chance(odds, games); return c ? `<p class="mb-chance ${c.low ? "low" : ""}">${c.low ? "⚠️ " : ""}${c.text}</p>` : ""; };

  function summary(r) {
    const v = r.views, won = v.filter((x) => x.cls === "hit").length, left = v.filter(still).length;
    if (r.result === "won") return "You won " + signed(r.cur, r.bet.stake * (r.bet.odds - 1));
    if (r.result === "lost") return "Lost " + signed(r.cur, -r.bet.stake);
    if (v.some((x) => x.cls === "miss")) return "One game lost";
    return v.length === 1 ? (v[0].live ? "Playing now" : "Waiting") : `${won} of ${v.length} won · ${left} to go`;
  }

  // Closed: what the bet is and how far it is. Tap it and the games open.
  function card(r) {
    const b = r.bet, v = inOrder(r), isOpen = opened.has(r.id);
    const tone = r.result === "won" ? "w" : r.result === "lost" || v.some((x) => x.cls === "miss") ? "l" : "p";
    const title = v.length === 1 ? v[0].game : v.map((x) => x.game.split(" v ")[0]).join(", ");
    const live = r.result === "pending" && v.some((x) => x.live);
    return `<article class="mb-card ${tone}${isOpen ? " open" : ""}">
      <button class="mb-head" data-card="${r.id}" aria-expanded="${isOpen}">
        <span class="mb-top"><small>${r.plan ? `€${r.plan.stake} plan` : "Your slip"} · ${money(r.cur, b.stake)}</small>${live ? `<i class="mb-live">${liveLabel(v.find((x) => x.live))}</i>` : ""}</span>
        <span class="mb-mid"><b>${title}</b><em>${money(r.cur, b.stake * b.odds)}</em></span>
        <span class="mb-steps">${v.map((x) => `<i class="${x.cls}"></i>`).join("")}</span>
        <span class="mb-bottom"><small>${summary(r)}</small><i class="mb-arrow">⌄</i></span>
      </button>
      ${r.result === "pending" && !v.some((x) => x.cls === "miss" || x.cls === "hit" || x.live) ? oddsLine(b.odds, v.length) : ""}
      ${isOpen ? `<div class="mb-games">${v.map((x) => gameRow(r, x)).join("")}<button class="mb-more" data-opts="${r.id}">Options</button></div>` : ""}</article>`;
  }

  function sheetBody(r) {
    const b = r.bet;
    if (sheet.game != null) {   // one game
      const v = r.views[sheet.game], a = b.analysis && b.analysis.games[sheet.game];
      return `<h3>${v.game}</h3><p class="mb-logos">${(v.logos || []).map(app.badge).join("")}</p>
        <p>Your pick: <b>${v.label}</b></p><p>${v.chip}</p>${v.kick ? `<p>Kick-off ${when(v.kick)}</p>` : ""}${v.goals.map((x) => `<p>⚽ ${x.at} · ${x.score.replace("-", "–")} · ${x.who}</p>`).join("")}${still(v) && r.result === "pending" ? `<p>You need: <b>${v.need}</b></p>` : ""}
        ${still(v) && !v.found && v.kick && new Date(v.kick).getTime() < Date.now() - 105 * 60000 ? `<p>No result found for this game. Look it up, or type the final score yourself:</p>
          <p class="mb-score-in"><input id="scH" type="number" inputmode="numeric" min="0" max="30" placeholder="Home"> – <input id="scA" type="number" inputmode="numeric" min="0" max="30" placeholder="Away"></p>
          <button class="mb-act" data-setscore="${r.bet.leg}|${sheet.game}">Save this score</button>
          <button class="mb-act" data-res="${r.bet.leg}" ${busy.has(r.bet.leg) ? "disabled" : ""}>${busy.has(r.bet.leg) ? "Looking…" : "Look it up"}</button>` : ""}
        ${v.id ? `<button class="mb-act" data-match="${v.id}">📺 Follow this match</button>` : ""}
        ${a ? `<div class="ai-line ${TONE[a.verdict]}"><b>${SAY[a.verdict]}</b><span>For: ${a.for}</span><span>Against: ${a.against}</span>${a.source ? `<a href="${a.source}" target="_blank" rel="noopener">Source</a>` : ""}</div>` : ""}`;
    }
    const waiting = r.result === "pending", hid = hidden().has(r.id);
    return `<h3>${money(r.cur, b.stake)} at ${b.odds.toFixed(2)}</h3>
      ${r.slip && (waiting || b.analysis) ? analysisOf(b) : ""}
      ${r.slip && r.result !== "won" && unknown(b) ? `<button class="mb-act" data-res="${b.leg}" ${busy.has(b.leg) ? "disabled" : ""}>${busy.has(b.leg) ? "Looking…" : "Get the result"}</button>` : ""}
      ${waiting ? `<button class="mb-act" data-mark="${r.id}|won">I won</button><button class="mb-act" data-mark="${r.id}|lost">I lost</button>` : ""}
      <button class="mb-act" data-hide="${r.id}">${hid ? "Unhide" : "Hide"}</button><button class="mb-act red" data-mark="${r.id}|remove">Remove</button>`;
  }

  function render() {
    const box = $("slips"); if (!box || !app) return;
    const all = rows(), hid = hidden();
    const match = { running: (r) => r.result === "pending", won: (r) => r.result === "won", lost: (r) => r.result === "lost", all: () => true };
    const of = (k) => all.filter((r) => (k === "hidden" ? hid.has(r.id) : !hid.has(r.id) && match[k](r)));
    const list = of(filter);
    const names = [["running", "Running"], ["won", "Won"], ["lost", "Lost"], ["all", "All"], ["hidden", "Hidden"]];
    box.innerHTML = `<select class="inp mb-show" aria-label="Which bets">${names.map(([k, n]) => `<option value="${k}" ${k === filter ? "selected" : ""}>${n} (${of(k).length})</option>`).join("")}</select>`
      + (list.length ? list.map(card).join("") : `<div class="hint">${all.length ? "Nothing here. Change the list above." : "No bets yet. Scan a slip."}</div>`);
    $("moneyTop").innerHTML = top(all);
    $("planBox").innerHTML = plansBar();
    const r = sheet && all.find((y) => y.id === sheet.id), pop = $("sheet");
    if (!r) sheet = null;
    pop.hidden = !sheet;
    pop.innerHTML = sheet ? `<div class="mb-pop" role="dialog">${sheetBody(r)}<button class="mb-act close" data-close>Close</button></div>` : "";

    const on = (root, sel, fn) => root.querySelectorAll(sel).forEach((x) => { x.onclick = () => fn(x); });
    const shut = () => { sheet = null; render(); };
    box.querySelector(".mb-show").onchange = (e) => { filter = e.target.value; render(); };
    on(box, "[data-card]", (x) => { const id = x.dataset.card; if (!opened.delete(id)) opened.add(id); render(); });
    on(box, "[data-game]", (x) => { const [id, i] = x.dataset.game.split("|"); sheet = { id, game: +i }; render(); });
    on(box, "[data-opts]", (x) => { sheet = { id: x.dataset.opts, game: null }; render(); });
    pop.onclick = (e) => { if (e.target === pop) shut(); };
    on(pop, "[data-close]", shut);
    on(pop, "[data-res]", (x) => lookUp(+x.dataset.res));
    on(pop, "[data-setscore]", (x) => {
      const [leg, i] = x.dataset.setscore.split("|").map(Number), h = parseInt($("scH").value, 10), a = parseInt($("scA").value, 10);
      if (!(h >= 0 && h < 30 && a >= 0 && a < 30)) { note("Type both scores, like 2 and 1."); return; }
      save(load().map((b) => (b.leg === leg ? { ...b, scores: b.selections.map((_, k) => (k === i ? { home: h, away: a, pick: null, source: "" } : (b.scores || [])[k] || null)) } : b)));
      shut();
    });
    on(pop, "[data-ana]", (x) => analyse(+x.dataset.ana));
    on(pop, "[data-hide]", (x) => { const h = hidden(), id = x.dataset.hide; if (!h.delete(id)) h.add(id); setHidden(h); shut(); });
    on($("planBox"), "[data-plan]", (x) => {
      const stake = +x.dataset.plan, what = x.dataset.do;
      if (what === "choose") app.choose(stake);
      else if (what === "reset") { if (confirm("Start this plan again? Its bets are cleared from this list.")) app.reset(stake); }
      else { filter = "running"; render(); document.querySelector(".tab[data-view='plans']").click(); }
    });
    on(pop, "[data-mark]", (x) => {
      const [id, what] = x.dataset.mark.split("|"), bet = all.find((y) => y.id === id);
      if (!bet || !confirm(what === "remove" ? "Remove this bet?" : "Mark this bet as " + what.toUpperCase() + "?")) return;
      sheet = null;
      if (bet.plan) { app.hand(bet.plan.stake, what === "remove" ? "remove:" + bet.bet.leg : what); render(); return; }
      if (what !== "remove") filter = what;   // stay with the bet you just marked
      save(what === "remove" ? load().filter((b) => b.leg !== bet.bet.leg) : load().map((b) => (b.leg === bet.bet.leg ? { ...b, result: what, returnAmount: what === "won" ? b.stake * b.odds : 0 } : b)));
      render();
    });
    // finished games the app has no score for are looked up by itself: at most 3 times a slip, 3 hours apart
    const due = get(KEY) && app.ready() && all.find((r) => r.slip && r.result !== "won" && !busy.has(r.slip.leg) && (r.slip.looks || 0) < 3 && Date.now() - (r.slip.lookedAt || 0) > 3 * 3600000 && unknown(r.slip));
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
      <div id="scanOdds">${oddsLine(form.odds, form.games.length)}</div>
      <button class="place-btn" id="scanSave">Looks right, save</button><button class="link-btn" id="scanCancel">Cancel</button></article>`;
    $("scanCheck").querySelectorAll("[data-f]").forEach((el) => { el.onchange = () => {
      const [a, b] = el.dataset.f.split(".");
      if (!b) form[a] = el.value.replace(",", ".");
      else form.games[a][b] = b === "kickoff" ? (el.value ? new Date(el.value).toISOString() : null) : b === "line" ? el.value.replace(",", ".") : el.value;
      if (b === "type") check(); else $("scanOdds").innerHTML = oddsLine(form.odds, form.games.length);
    }; });
    $("scanCancel").onclick = () => { form = null; $("scanCheck").innerHTML = ""; };
    $("scanSave").onclick = () => {
      if (!(Number(form.stake) > 0) || !(Number(form.odds) > 1)) { alert("Fill in the stake and the total odds."); return; }
      const bet = g.Scan.toBet(form);
      save([bet, ...load()]); form = null; $("scanCheck").innerHTML = ""; filter = "running"; opened.add("s" + bet.leg); render(); analyse(bet.leg);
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

  // For the Days page: scanned slips with a game on that day, each game marked won or lost.
  function onDay(day, games) {
    const key = (t) => { const x = new Date(t); return x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(x.getDate()); };
    return load().filter((b) => (b.selections || []).some((s) => key(s.kickoff || b.leg) === day)).map((b) => {
      const known = extraOf(b).concat(games || []);
      return { stake: b.stake, odds: b.odds, result: app.effectiveResult(b, known).result,
        games: app.betView(b, known).map((v, i) => ({ match: b.selections[i].match, bet: v.label, state: v.cls, score: v.score })) };
    });
  }

  // Every scanned bet as money, for the Money page.
  const all = () => load().map((b) => ({ stake: b.stake, odds: b.odds, result: app.effectiveResult(b, extraOf(b)).result }));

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
  // Each game the AI judged before kick-off, with how it ended: [{verdict, state: "hit"|"miss"}], finished games only.
  function verdictItems() {
    if (!app) return [];
    const out = [];
    for (const b of load()) {
      if (!b.analysis || !b.analysis.games) continue;
      let views; try { views = app.betView(b, extraOf(b)); } catch { continue; }
      views.forEach((v, i) => {
        const a = b.analysis.games[i], sel = (b.selections || [])[i] || {};
        const kick = new Date(v.kick || sel.kickoff || 0).getTime();
        if (!a || v.live || (v.cls !== "hit" && v.cls !== "miss") || !(kick > new Date(b.analysis.at).getTime())) return;   // judged before the game, and the game is over
        out.push({ verdict: a.verdict, state: v.cls });
      });
    }
    return out;
  }
  g.Slips = { start, render, onDay, all, verdictItems };
})(globalThis);
