// "My slips": the scan button, the check-it screen and the list of scanned bets. Kept on this phone.
(function (g) {
  const SLIPS = "md_slips_v1", KEY = "md_ai_key";
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const load = () => { try { return JSON.parse(get(SLIPS)) || []; } catch { return []; } };
  const save = (list) => localStorage.setItem(SLIPS, JSON.stringify(list));
  const $ = (id) => document.getElementById(id);
  const WHAT = { team_win: "A team wins", double_chance: "A team wins or draws", draw: "Draw", over_goals: "More goals than", under_goals: "Fewer goals than", btts: "Both teams score", other: "Something else (I mark it)" };
  let app = null, form = null;   // app: { effectiveResult, betView, legRows, events() }

  const money = (b, n) => `${b.currency ? b.currency + " " : ""}${n.toFixed(2)}`;
  function render() {
    const box = $("slips"); if (!box || !app) return;
    const list = load();
    box.innerHTML = list.map((b, i) => {
      const r = app.effectiveResult(b), views = app.betView(b);
      const head = r.result === "won" ? `<span class="pill won">Won ${money(b, b.stake * b.odds)}</span>` : r.result === "lost" ? `<span class="pill lost">Lost ${money(b, b.stake)}</span>` : `<span class="pill pending">Running</span>`;
      return `<article class="plan"><div class="pend-head"><b>${views.length === 1 ? views[0].game : views.length + " games"}</b>${head}</div>
        <div class="pend-money">Stake ${money(b, b.stake)} at ${b.odds.toFixed(2)} · returns ${money(b, b.stake * b.odds)}</div>
        ${app.legRows(views)}
        <div class="pend-hand">${r.result === "pending" ? `<button class="link-btn inline" data-slip="${i}|won">I won</button> · <button class="link-btn inline" data-slip="${i}|lost">I lost</button> · ` : ""}<button class="link-btn inline" data-slip="${i}|remove">Remove</button></div></article>`;
    }).join("");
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
      save([g.Scan.toBet(form), ...load()]); form = null; $("scanCheck").innerHTML = ""; render();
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
