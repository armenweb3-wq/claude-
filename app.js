/* Renders the dashboard from window.BETTING_DATA + live.json. No build step. */
(function () {
  const D = window.BETTING_DATA;
  const cur = "€";   // one money sign across the app
  const fmt = (n) => cur + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt0 = (n) => cur + Math.round(n).toLocaleString();
  // Safe element lookup: if a container is missing (e.g. a stale cached page),
  // return a harmless stub so one missing node can never blank the whole app.
  const STUB = { innerHTML: "", textContent: "", value: "", style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, querySelectorAll() { return []; }, insertAdjacentHTML() {}, set onclick(f) {}, get onclick() { return null; } };
  const $ = (id) => document.getElementById(id) || STUB;
  const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

  // ---- attempts: committed (shared via data.js) + local (this device only) ----
  const LS_KEY = "wc_local_attempts_v1";
  const DEL_KEY = "wc_deleted_ids_v1";
  const SET_KEY = "wc_settle_cache_v1";
  const loadLocal = () => { try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch { return []; } };
  const saveLocal = (a) => localStorage.setItem(LS_KEY, JSON.stringify(a));
  const loadDeleted = () => { try { return JSON.parse(localStorage.getItem(DEL_KEY)) || []; } catch { return []; } };
  const saveDeleted = (a) => localStorage.setItem(DEL_KEY, JSON.stringify(a));
  // sticky settlement cache: once a bet settles from a finished score, remember it
  // so it never reverts when that match scrolls out of the live feed window.
  const loadSettle = () => { try { return JSON.parse(localStorage.getItem(SET_KEY)) || {}; } catch { return {}; } };
  const saveSettle = (o) => localStorage.setItem(SET_KEY, JSON.stringify(o));
  const betKey = (b) => `${b.match}|${b.leg}|${b.stake}|${b.odds}`;
  function getAttempts() {
    let shared = (D.attempts || []).map((a) => ({ ...a, source: "shared" }));
    if (aiTrack && aiTrack.bets) { // self-driving AI track from ai-track.json (autopilot)
      shared = shared.filter((a) => (a.owner || "") !== "AI");
      shared.push({ id: 2, owner: "AI", keepLabel: true, label: aiTrack.label || "Model (auto)", source: "shared",
        startingBankroll: aiTrack.startingBankroll, targetLegs: aiTrack.targetLegs, targetMultiplierPerLeg: aiTrack.targetMultiplierPerLeg,
        status: aiTrack.status, bets: aiTrack.bets, run: aiTrack.run });
    }
    if (aiTrack2 && aiTrack2.bets) { // self-driving AI 2.0 track
      shared = shared.filter((a) => (a.owner || "") !== "AI2");
      shared.push({ id: 6, owner: "AI2", keepLabel: true, label: aiTrack2.label || "AI 2.0", source: "shared",
        startingBankroll: aiTrack2.startingBankroll, targetLegs: aiTrack2.targetLegs, targetMultiplierPerLeg: aiTrack2.targetMultiplierPerLeg,
        status: aiTrack2.status, bets: aiTrack2.bets, run: aiTrack2.run });
    }
    if (aiTrack3 && aiTrack3.bets) { // self-driving Pro flat-stake track
      shared = shared.filter((a) => (a.owner || "") !== "AI3");
      shared.push({ id: 7, owner: "AI3", keepLabel: true, label: aiTrack3.label || "Pro (flat-stake)", source: "shared",
        startingBankroll: aiTrack3.startingBankroll, mode: "flat", stakePct: aiTrack3.stakePct || 0.1,
        status: aiTrack3.status, bets: aiTrack3.bets });
    }
    const local = loadLocal().map((a) => ({ ...a, source: "local" }));
    const deleted = loadDeleted();
    let all = shared.concat(local).filter((a) => !deleted.includes("s" + a.id) && !deleted.includes(a.id));
    if (!all.length) all = [{ id: 1, label: "Run 1", startingBankroll: 340, status: "active", bets: [], source: "shared", _placeholder: true }];
    return all;
  }
  let viewIdx = null; // which attempt is being viewed; null => latest
  let aiTrack = null; // self-driving Model track (ai-track.json)
  let aiTrack2 = null; // self-driving AI 2.0 track (ai2-track.json)
  let aiTrack3 = null; // self-driving Pro flat-stake track (ai3-track.json)
  let curated = null; // curated picks queue (picks.json)
  let odds = null; // multi-sport odds (odds.json)
  let feedUpdatedAt = null; // scores feed freshness (live.json updatedAt)
  function renderHealth() {
    const el = $("feedHealth");
    if (!feedUpdatedAt) { el.innerHTML = ""; return; }
    const age = Math.max(0, Math.floor((Date.now() - new Date(feedUpdatedAt)) / 60000));
    const cls = age < 15 ? "ok" : age < 40 ? "warn" : "bad";
    el.innerHTML = `<span class="hdot ${cls}"></span>${age < 1 ? "live" : age + "m"}`;
    el.title = "Scores feed updated " + age + " min ago" + (age >= 40 ? " — may be stale" : "");
  }

  // =====================================================================
  //  AUTO-SETTLEMENT ENGINE
  // =====================================================================
  const MANUAL_TYPES = ["corners", "cards", "shots", "shot_on_target", "player", "other"];
  // Team-name matching lives in lib/teams.js (shared with the bots).
  const matchFor = (bet, matches) => globalThis.Teams.findMatch(bet.match, matches, bet.kickoff);
  const teamSide = (m, team) => globalThis.Teams.side(m, team);
  function legState(sel, m) {
    if (!sel || typeof sel === "string") return "manual";
    if (sel.decided) return sel.decided === "won" ? "hit" : "miss";   // a pick the score alone can't settle, looked up
    if (globalThis.Extras && globalThis.Extras.TYPES.includes(sel.type)) return globalThis.Extras.settle(sel, m);
    if (sel.manual || MANUAL_TYPES.includes(sel.type)) return "manual";
    if (!m) return "pending";
    const fin = m.status === "FINISHED", hs = m.homeScore, as = m.awayScore;
    if (hs == null || as == null) return "pending";
    const total = hs + as;
    switch (sel.type) {
      case "over_goals": return total > sel.line ? "hit" : fin ? "miss" : "pending";
      case "under_goals": return total > sel.line ? "miss" : fin ? "hit" : "pending";
      case "btts": return hs > 0 && as > 0 ? "hit" : fin ? "miss" : "pending";
      case "team_win": { const s = teamSide(m, sel.team); if (!s) return "manual"; const w = s === "home" ? hs > as : as > hs; return fin ? (w ? "hit" : "miss") : "pending"; }
      case "double_chance": { const s = teamSide(m, sel.team); if (!s) return "manual"; const ok = s === "home" ? hs >= as : as >= hs; return fin ? (ok ? "hit" : "miss") : "pending"; }
      case "draw": return fin ? (hs === as ? "hit" : "miss") : "pending";
      case "no_draw": return fin ? (hs !== as ? "hit" : "miss") : "pending";
      default: return "manual";
    }
  }
  function evaluateBet(bet, matches) {
    const m = matchFor(bet, matches);
    const legs = (bet.selections || []).map((s) => ({ label: typeof s === "string" ? s : plainOf(s), state: legState(s, s && s.match && bet.package ? globalThis.Teams.findMatch(s.match, matches, s.kickoff) : m) }));
    const hasMiss = legs.some((l) => l.state === "miss");
    const auto = legs.filter((l) => l.state !== "manual");
    const allAutoHit = auto.length > 0 && auto.every((l) => l.state === "hit");
    const hasManual = legs.some((l) => l.state === "manual");
    let verdict = "pending";
    if (hasMiss) verdict = "lost"; else if (allAutoHit && !hasManual) verdict = "won";
    return { match: m, legs, verdict, hasManual, allAutoHit };
  }
  function effectiveResult(bet, matches) {
    if (bet.result === "won" || bet.result === "lost") return { result: bet.result, ret: bet.returnAmount, auto: false };
    const ev = evaluateBet(bet, matches);
    // A scanned slip is worked out from the scores every time, never from an old verdict: a wrong one would stick.
    if (bet.scanned) return ev.verdict === "pending" ? { result: "pending", ret: 0, auto: false, ev } : { result: ev.verdict, ret: ev.verdict === "won" ? bet.stake * bet.odds : 0, auto: true, ev };
    if (ev.verdict === "won" || ev.verdict === "lost") {
      const ret = ev.verdict === "won" ? bet.stake * bet.odds : 0;
      const c = loadSettle(); c[betKey(bet)] = { result: ev.verdict, ret }; saveSettle(c); // remember it
      return { result: ev.verdict, ret, auto: true, ev };
    }
    const cached = loadSettle()[betKey(bet)]; // match left the feed but we already settled it
    if (cached) return { result: cached.result, ret: cached.ret, auto: true, ev };
    return { result: "pending", ret: 0, auto: false, ev };
  }

  // =====================================================================
  //  RENDER
  // =====================================================================
  let lastMatches = [];
  function render(matches) {
    try { renderInner(matches); } catch (e) { console.error("render error:", e); }
  }
  // ---- tap a numbered box: what was bet that day and how it ended ----
  let boxBets = {};
  const openRuns = new Set();
  function renderOldRuns(track) {
    const box = $("oldRuns"); if (!box) return;
    const old = ((track && track.history) || []).slice().reverse();
    box.innerHTML = old.length ? `<h2>Earlier runs</h2>` + old.map((r) => {
      const lost = r.bets.find((b) => b.result === "lost");
      const dots = r.bets.map((b) => { const id = r.run + ":" + b.leg; boxBets[id] = { bet: b, result: b.result }; return `<button class="dot ${b.result === "won" ? "won" : b.result === "lost" ? "lost" : "pending"}" data-box="${id}">${b.leg}</button>`; }).join("");
      return `<details class="backup" data-run="${r.run}" ${openRuns.has(String(r.run)) ? "open" : ""}><summary>Run ${r.run} · ${r.wins} won${lost ? " · lost at " + lost.leg : ""}</summary><div class="streak">${dots}</div></details>`;
    }).join("") : "";
    box.querySelectorAll("details").forEach((d) => { d.ontoggle = () => { if (d.open) openRuns.add(d.dataset.run); else openRuns.delete(d.dataset.run); }; });
  }
  function wireBoxes() {
    document.querySelectorAll("[data-box]").forEach((x) => { x.onclick = () => showBox(x.dataset.box); });
  }
  const scoreDays = {};   // one question per date, kept while the app is open
  async function scoreOf(bet) {
    const at = new Date(bet.kickoff || bet.date + "T12:00:00Z");
    for (const back of [0, 1]) {   // a late game can sit under the day before
      const day = new Date(at.getTime() - back * 86400000).toISOString().slice(0, 10).replace(/-/g, "");
      if (!scoreDays[day]) scoreDays[day] = globalThis.Live.read(null, day).catch((e) => { delete scoreDays[day]; throw e; });
      const m = globalThis.Teams.findMatch(bet.match, await scoreDays[day], bet.kickoff);
      if (m) return m;
    }
    return null;
  }
  let boxShown = null;
  function showBox(id) {
    const e = boxBets[id]; if (!e) return;
    const b = e.bet, won = e.result === "won", lost = e.result === "lost", pop = $("legSheet");
    boxShown = id;
    const picks = (b.selections || []).map((s) => `<p>Bet: <b>${typeof s === "string" ? s : plainOf(s)}</b></p>`).join("");
    pop.innerHTML = `<div class="mb-pop" role="dialog"><h3>${(b.match || "").replace(" vs ", " v ")}</h3>
      <p>Leg ${b.leg} · ${new Date(b.date + "T12:00:00").toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</p>${picks}
      <p>${fmt(b.stake)} at ${b.odds.toFixed(2)}</p>
      <p class="box-res ${won ? "w" : lost ? "l" : ""}">${won ? "✅ Won " + fmt(b.stake * b.odds) : lost ? "❌ Lost " + fmt(b.stake) : "⏳ Not finished yet"}</p>
      <div id="boxScore"><p>Looking for the score…</p></div>
      <button class="mb-act close">Close</button></div>`;
    pop.hidden = false;
    const shut = () => { pop.hidden = true; boxShown = null; };
    pop.onclick = (ev) => { if (ev.target === pop) shut(); };
    pop.querySelector(".close").onclick = shut;
    const put = (html) => { if (boxShown === id) $("boxScore").innerHTML = html; };
    scoreOf(b).then((m) => put(m ? `<p class="box-score">${m.home} <b>${m.homeScore} – ${m.awayScore}</b> ${m.away}${m.status === "FINISHED" ? "" : m.status === "EXTRA" ? " · after extra time" : " · " + m.minute}</p>` + (m.goals || []).map((g) => `<p>⚽ ${g.at} · ${g.score.replace("-", "–")} · ${g.who}</p>`).join("") + (m.id ? `<button class="mb-act" data-match="${m.id}">Full match details</button>` : "") : "<p>No score found for this game.</p>"))
      .catch(() => put("<p>Couldn't get the score. Check your connection and tap the box again.</p>"));
  }

  function renderInner(matches) {
    lastMatches = matches || [];
    const attempts = getAttempts();
    if (viewIdx == null) {
      // default to the latest NON-AI (your) attempt, else the latest overall
      let idx = attempts.length - 1;
      for (let i = attempts.length - 1; i >= 0; i--) { if (!(attempts[i].owner || "").startsWith("AI")) { idx = i; break; } }
      viewIdx = idx;
    }
    if (viewIdx >= attempts.length) viewIdx = attempts.length - 1;
    const labels = displayLabels(attempts).map((l, i) => ({ AI: "Small steps", AI2: "Double up", AI3: "Careful" })[attempts[i].owner] || l);
    const A = attempts[viewIdx];
    const Alabel = labels[viewIdx];
    const startBank = A.startingBankroll;
    const tLegs = A.targetLegs || D.targetLegs;            // per-strategy target legs
    const tMult = A.targetMultiplierPerLeg || D.targetMultiplierPerLeg; // per-strategy odds/leg

    // delete works on every attempt; shared ones are hidden on-device (restorable)
    const delBtn = $("deleteBtn");
    delBtn.style.display = "";
    delBtn.onclick = () => deleteAttempt(A);
    const restoreBtn = $("restoreBtn");
    if (loadDeleted().length) { restoreBtn.style.display = ""; restoreBtn.onclick = () => { saveDeleted([]); viewIdx = null; render(lastMatches); }; }
    else restoreBtn.style.display = "none";

    renderAttemptBar(attempts, labels);

    const flat = A.mode === "flat";
    const eff = (A.bets || []).map((b) => ({ bet: b, ...effectiveResult(b, lastMatches) }));
    const settled = eff.filter((e) => e.result === "won" || e.result === "lost");
    const wins = settled.filter((e) => e.result === "won");
    const losses = settled.filter((e) => e.result === "lost");
    const hitRate = settled.length ? (wins.length / settled.length) * 100 : 0;
    const legsDone = settled.length;

    let bankroll, broken;
    if (flat) {
      bankroll = settled.reduce((s, e) => s + (e.result === "won" ? (e.ret - e.bet.stake) : -e.bet.stake), startBank);
      bankroll = Math.round(bankroll * 100) / 100;
      broken = bankroll < startBank * 0.05;
    } else {
      bankroll = startBank;
      if (settled.length) { const last = settled[settled.length - 1]; bankroll = last.result === "won" ? last.ret : 0; }
      broken = losses.length > 0;
    }
    const currentLeg = Math.min(legsDone + 1, tLegs);
    const profit = bankroll - startBank;
    const roi = startBank ? (profit / startBank) * 100 : 0;
    const targetNow = startBank * Math.pow(tMult, legsDone);

    const runTag = A.run && A.run > 1 ? " · run " + A.run : "";
    const shareTag = (A.source === "local" ? " · 📱 on this phone only (tell AI to share)" : "") + runTag;
    $("legLabel").textContent = (flat
      ? Alabel + " · " + wins.length + "W " + losses.length + "L · flat " + Math.round((A.stakePct || 0.1) * 100) + "%/bet"
      : (broken ? Alabel + " · run lost" : Alabel + " · bet " + currentLeg + " of " + tLegs)) + shareTag;
    const bankEl = $("bankroll"); bankEl.textContent = fmt(bankroll); bankEl.className = "bankroll " + (profit >= 0 ? "green" : "red");
    const profEl = $("profit"); profEl.textContent = (profit >= 0 ? "▲ +" : "▼ ") + fmt(Math.abs(profit)) + " from " + fmt(startBank); profEl.className = "profit " + (profit >= 0 ? "green" : "red");
    if (flat) {
      $("pace").textContent = broken ? "Bankroll depleted" : "Bets 10% each time";
      $("progressBar").style.width = Math.min(Math.max(bankroll / (startBank * 2) * 100, 0), 100) + "%";
      $("progressLabel").textContent = settled.length + " bets settled · " + Math.round((A.stakePct || 0.1) * 100) + "% of bankroll staked each";
    } else {
      $("pace").textContent = broken ? "Run ended — tap “New run” to start again" : "Every bet must win";
      $("progressBar").style.width = Math.min((wins.length / tLegs) * 100, 100) + "%";
      $("progressLabel").textContent = wins.length + " of " + tLegs + " wins · all " + tLegs + " would make about " + fmt0(startBank * Math.pow(tMult, tLegs));
    }

    $("mini").innerHTML = `
      <div class="card"><div class="v">${wins.length}W / ${losses.length}L</div><div class="l">Record</div></div>
      <div class="card"><div class="v">${hitRate.toFixed(0)}%</div><div class="l">Hit rate</div></div>`;

    // ACTIVE BET
    const activeEff = eff.find((e) => e.bet.result === "pending");
    if (activeEff) {
      const b = activeEff.bet, ev = activeEff.ev || evaluateBet(b, lastMatches), ret = b.stake * b.odds;
      const badge = { hit: "Won ·", miss: "Lost ·", pending: "Waiting ·", manual: "By hand ·" };
      const legsHtml = ev.legs.map((l) => `<li>${badge[l.state]} ${l.label}${l.state === "manual" ? ' <span class="sub">(confirm manually)</span>' : ""}</li>`).join("");
      let v = "";
      if (ev.verdict === "won") v = `<div class="verdict won">AUTO-SETTLED: WON → ${fmt(ret)}</div>`;
      else if (ev.verdict === "lost") v = `<div class="verdict lost">AUTO-SETTLED: LOST</div>`;
      else if (ev.match && ev.match.status === "FINISHED" && ev.allAutoHit && ev.hasManual) v = `<div class="verdict wait">Auto legs passed ✓ — confirm corners/cards</div>`;
      // kickoff countdown for the upcoming match
      const kick = b.kickoff || (ev.match && ev.match.utcDate);
      const status = ev.match && ev.match.status;
      let cd = "";
      if (kick && (status === "TIMED" || status === "SCHEDULED" || !status)) cd = `<div class="cd-line">Kicks off in <span class="cd" data-kick="${kick}">…</span></div>`;
      else if (status === "IN_PLAY" || status === "PAUSED") {
        const at = ev.match.minute ? (ev.match.minute === "HT" ? "Half time" : "Live " + ev.match.minute) : "Live now";
        cd = `<div class="cd-line live">● ${at}${kick ? " · kick-off " + new Date(kick).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}</div>`;
      }
      $("activeSection").style.display = "";
      $("active").innerHTML = `
        <span class="tag">Placed · ${status === "FINISHED" ? "full time" : status === "IN_PLAY" || status === "PAUSED" ? "in play" : "upcoming"}</span>
        <div class="h">${b.match}</div>
        <div class="m">Leg ${b.leg} · odds ${b.odds.toFixed(2)}${b.oddsReal ? " (real)" : ""} · returns ${fmt(ret)} if it lands</div>
        ${cd}
        <ul class="legs">${legsHtml}</ul>${v}<div id="activeLive"></div>${ev.match && ev.match.id ? `<button class="mb-act" data-match="${ev.match.id}">📺 Follow this match</button>` : ""}`;
    } else { $("activeSection").style.display = "none"; }

    renderPicks();

    // STREAK / bet history dots
    let dots = "";
    boxBets = {};
    eff.forEach((e) => { boxBets["now:" + e.bet.leg] = { bet: e.bet, result: e.result }; });
    if (flat) {
      eff.forEach((e, i) => {
        const cls = "dot " + (e.result === "won" ? "won" : e.result === "lost" ? "lost" : "pending");
        dots += `<button class="${cls}" data-box="now:${e.bet.leg}">${i + 1}</button>`;
      });
      if (!eff.length) dots = `<div class="sub" style="color:var(--muted)">No bets yet.</div>`;
    } else {
      for (let i = 1; i <= tLegs; i++) {
        const e = eff.find((x) => x.bet.leg === i);
        let cls = "dot"; if (e) cls += " " + (e.result === "won" ? "won" : e.result === "lost" ? "lost" : "pending");
        dots += `<button class="${cls}" ${e ? `data-box="now:${i}"` : "disabled"}>${i}</button>`;
      }
    }
    $("streak").innerHTML = dots;
    renderOldRuns(A.owner === "AI" ? aiTrack : A.owner === "AI2" ? aiTrack2 : A.owner === "AI3" ? aiTrack3 : null);
    renderRunList(attempts, labels);
    wireBoxes();

    // RESULTS
    $("results").innerHTML = eff.slice().reverse().map((e) => {
      const b = e.bet;
      return `<div class="bet ${e.result}">
        <div class="bet-top"><span class="leg">Leg ${b.leg} · ${b.date}</span><span class="pill ${e.result}">${e.result}${e.auto ? " · auto" : ""}</span></div>
        <div class="bet-match">${b.match}</div>
        <div class="bet-sel">${(b.selections || []).map((s) => (typeof s === "string" ? s : plainOf(s))).join(" · ")}</div>
        <div class="bet-fig"><span>Odds <b>${b.odds.toFixed(2)}</b></span><span>Stake <b>${fmt(b.stake)}</b></span><span class="ret ${e.result === "won" ? "won" : ""}">${e.result === "pending" ? "in play" : "→ " + fmt(e.ret)}</span></div>
      </div>`;
    }).join("") || `<div class="card">No bets in this run yet.</div>`;

    // chart series
    const cLabels = ["Start"], cActual = [startBank], cTarget = [startBank];
    if (flat) {
      let run = startBank;
      eff.forEach((e, i) => {
        cLabels.push("B" + (i + 1));
        if (e.result === "won") run = Math.round((run + (e.ret - e.bet.stake)) * 100) / 100;
        else if (e.result === "lost") run = Math.round((run - e.bet.stake) * 100) / 100;
        cActual.push(e.result === "pending" ? null : run);
        cTarget.push(startBank);
      });
    } else {
      for (let i = 1; i <= tLegs; i++) {
        cLabels.push("L" + i);
        cTarget.push(startBank * Math.pow(tMult, i));
        const e = eff.find((x) => x.bet.leg === i);
        cActual.push(e && (e.result === "won" || e.result === "lost") ? e.ret : null);
      }
    }
    drawChart(cLabels, cActual, cTarget, flat);

    if (flat) {
      $("reality").innerHTML = `Flat staking risks ${Math.round((A.stakePct || 0.1) * 100)}% of the bankroll per bet, so a loss only dents it — it can't be wiped out in one go like a compounding run. Honest expectation: it drifts slowly with variance and, without a true edge over the bookmaker's margin, tends to grind down over time. It's the disciplined approach, not a money machine.`;
    } else {
      const remaining = tLegs - wins.length;
      const pLeg = settled.length >= 1 ? Math.min(hitRate / 100, 0.95) : (tMult >= 1.9 ? 0.5 : 0.8);
      const pFinish = broken ? 0 : Math.pow(pLeg, Math.max(remaining, 0));
      $("reality").innerHTML = broken
        ? `This run busted at leg ${(losses[0] && losses[0].bet.leg) || "?"}. That's the math of a long chain — one swing ends it. Restart only with money you can fully lose.`
        : `${wins.length} win(s) so far. The odds don't reset each leg — at a ${(pLeg * 100).toFixed(0)}% per-leg rate, completing the remaining <b>${remaining}</b> legs is ~<b>${(pFinish * 100).toFixed(1)}%</b>. Stake only what you can lose.`;
    }

    if (lastMatches.length) renderLiveList(lastMatches, activeEff ? activeEff.bet : firstCandidate());
    renderBuilder(lastMatches);
    renderPlans();
    renderResults();
    renderPkgRun();
    renderInsights(lastMatches);
    renderArbScan();
    updateCountdowns();
  }

  // Display labels renumber automatically: non-AI attempts become Attempt 1..N
  // by position, so deleting one re-sequences the rest. AI keeps its own name.
  function displayLabels(attempts) {
    let n = 0;
    return attempts.map((a) => ((a.owner || "") === "AI" || a.keepLabel ? (a.label || "Model") : "Run " + (++n)));
  }
  function deleteAttempt(a) {
    const msg = "Delete this run?" + (a.source === "local"
      ? " Removes it from this phone."
      : " Hides it on this device (tap Restore to undo, or tell AI to remove it for everyone).");
    if (typeof confirm === "function" && !confirm(msg)) return;
    if (a.source === "local") saveLocal(loadLocal().filter((x) => x.id !== a.id));
    else { const t = loadDeleted(); if (!t.includes("s" + a.id)) t.push("s" + a.id); saveDeleted(t); }
    viewIdx = null;
    render(lastMatches);
  }
  // The AI runs page: one short card per run; a tap opens that run alone.
  let oldOpen = false;
  let openRun = null;   // null = the list, "pkg" = the package run, a number = that run
  function openCard(which) {
    openRun = which;
    if (typeof which === "number") viewIdx = which;
    render(lastMatches);
    toTop();
  }
  const toTop = () => { if (typeof scrollTo === "function") scrollTo(0, 0); };
  function renderRunList(attempts, labels) {
    const list = $("runList"); if (!list) return;
    const detail = typeof openRun === "number";
    list.hidden = openRun !== null;
    $("runBack").hidden = openRun === null;
    $("pkgRun").hidden = openRun !== "pkg";
    $("runDetail").hidden = !detail;
    $("runBack").onclick = () => openCard(null);
    // Plain words on every card: what it does, what it started with, what it has now, what it bets next.
    const card = (id, name, how, start, now, status, next, boxes) => `<div class="run-card" role="button" tabindex="0" data-run-open="${id}"><span class="rc-top"><b>${name}</b><i>›</i></span><small>${how}</small>
      <span class="rc-money"><span><u>Started with</u>${fmt(start)}</span><span><u>Has now</u><em class="${now > start ? "up" : now < start ? "down" : ""}">${fmt(now)}</em></span></span>
      <small class="rc-state">${status}</small></div>`;
    const times = (n) => n + " time" + (n === 1 ? "" : "s");
    const nextLine = (b) => {
      if (!b) return "No bet right now.";
      const picks = (b.selections || []).map((s) => (typeof s === "string" ? s : plainOf(s)));
      const kick = b.kickoff || ((b.selections || [])[0] || {}).kickoff;
      return `<b>Next bet:</b> ${picks.length > 1 ? picks.length + " games together" : (b.match || "").replace(" vs ", " v ") + " · " + (picks[0] || "")}${kick ? " · " + fmtKick(kick) : ""}`;
    };
    // The boxes: one per bet, green won, red lost. A tap shows what was bet and the result.
    const dot = (key, b, result, n) => { boxBets[key] = { bet: b, result }; return `<button class="dot ${result === "won" ? "won" : result === "lost" ? "lost" : "pending"}" data-box="${key}">${n}</button>`; };
    const boxesOf = (i, eff, goal, flat, track) => {
      let row = "";
      if (flat) row = eff.slice(-20).map((e, k) => dot("c" + i + ":" + k, e.bet, e.result, eff.length - Math.min(20, eff.length) + k + 1)).join("");
      else for (let n = 1; n <= goal; n++) { const e = eff.find((x) => x.bet.leg === n); row += e ? dot("c" + i + ":" + n, e.bet, e.result, n) : `<button class="dot" disabled>${n}</button>`; }
      const past = ((track && track.history) || []).slice().reverse();
      const runs = past.map((r) => { const lost = r.bets.find((b) => b.result === "lost"); return `<p>Run ${r.run} · ${r.wins} won${lost ? " · lost at bet " + lost.leg : ""}</p><div class="streak">${r.bets.map((b) => dot("p" + i + ":" + r.run + ":" + b.leg, b, b.result, b.leg)).join("")}</div>`; }).join("");
      const id = "p" + i;
      return `<div class="streak">${row || "<small>No bets yet.</small>"}</div>${flat && eff.length > 20 ? "<small>Last 20 bets. Tap the card for all.</small>" : ""}${past.length ? `<details class="rc-past" data-past="${id}" ${openRuns.has(id) ? "open" : ""}><summary>Earlier runs (${past.length})</summary>${runs}</details>` : ""}`;
    };
    let main = "", old = "";
    attempts.forEach((a, i) => {
      const eff = (a.bets || []).map((b) => ({ bet: b, ...effectiveResult(b, lastMatches) }));
      const done = eff.filter((e) => e.result === "won" || e.result === "lost"), won = done.filter((e) => e.result === "won").length, flat = a.mode === "flat";
      const cur = eff.find((e) => e.result === "pending"), auto = (a.owner || "").startsWith("AI");
      let bank = a.startingBankroll;
      if (flat) bank = done.reduce((n, e) => n + (e.result === "won" ? e.ret - e.bet.stake : -e.bet.stake), bank);
      else if (done.length) { const last = done[done.length - 1]; bank = last.result === "won" ? last.ret : 0; }
      const track = a.owner === "AI" ? aiTrack : a.owner === "AI2" ? aiTrack2 : null;
      const failed = ((track && track.history) || []).length;
      const goal = a.targetLegs || D.targetLegs, mult = a.targetMultiplierPerLeg || D.targetMultiplierPerLeg;
      const name = a.owner === "AI" ? "Small steps" : a.owner === "AI2" ? "Double up" : a.owner === "AI3" ? "Careful" : labels[i];
      const how = flat ? "Bets 10% of its money each time. One loss does not end it."
        : `Puts everything on each bet (odds about ${mult}). One loss ends it. Aim: ${goal} wins in a row.`;
      const status = flat ? `${won} won, ${done.length - won} lost` : done.length > won ? "Lost. This run is over." : `${won} of ${goal} wins so far${failed ? " · failed " + times(failed) + " before" : ""}`;
      const html = card(i, name, how, a.startingBankroll, bank, status, !flat && done.length > won ? "" : nextLine(cur && cur.bet), boxesOf(i, eff, goal, flat, track));
      if (auto) main += html; else old += html;
    });
    if (pkgRun) {
      let bank = pkgRun.start; pkgRun.bets.forEach((b) => { if (b.result === "won") bank = b.returnAmount; else if (b.result === "lost") bank = 0; });
      const cur = pkgRun.bets.find((b) => b.result === "pending"), failed = (pkgRun.history || []).length;
      const rounds = Array.from({ length: pkgRun.target }, (_, k) => { const b = pkgRun.bets.find((x) => x.leg === k + 1); return `<span class="dot ${b ? (b.result === "won" ? "won" : b.result === "lost" ? "lost" : "pending") : ""}">${k + 1}</span>`; }).join("");
      main += card("pkg", "Several games", `Puts everything on 2 to 3 games together. One miss ends it. Aim: ${pkgRun.target} wins in a row.`, pkgRun.start, bank,
        `${pkgRun.bets.filter((b) => b.result === "won").length} of ${pkgRun.target} wins so far${failed ? " · failed " + times(failed) + " before" : ""}`, nextLine(cur), `<div class="streak">${rounds}</div>`);
    }
    list.innerHTML = `<p class="fine"><b>Practice only. No real money.</b> Each card is a pretend account that follows the AI's picks, so you can see which way of betting holds up. Tap a card to see every bet it made.</p>${main}${old ? `<details class="backup" id="oldTests" ${oldOpen ? "open" : ""}><summary>Old tests from June</summary>${old}</details>` : ""}`;
    const box = list.querySelector && list.querySelector("#oldTests"); if (box) box.ontoggle = () => { oldOpen = box.open; };
    list.querySelectorAll("[data-run-open]").forEach((x) => { x.onclick = (ev) => { if (ev.target.closest("[data-box], details")) return; openCard(x.dataset.runOpen === "pkg" ? "pkg" : +x.dataset.runOpen); }; });
    list.querySelectorAll("[data-past]").forEach((d) => { d.ontoggle = () => { if (d.open) openRuns.add(d.dataset.past); else openRuns.delete(d.dataset.past); }; });
  }

  function renderAttemptBar(attempts, labels) {
    if (attempts.length <= 1) { $("attemptSwitch").innerHTML = ""; return; }
    $("attemptSwitch").innerHTML = attempts.map((a, i) => {
      const tag = a.status === "busted" ? "✗" : a.status === "won" ? "✓" : "•";
      const local = a.source === "local" ? " 📱" : "";
      return `<button class="attbtn ${i === viewIdx ? "active" : ""}" data-i="${i}">${labels[i]} ${tag}${local}</button>`;
    }).join("");
    $("attemptSwitch").querySelectorAll(".attbtn").forEach((b) => { b.onclick = () => { viewIdx = +b.dataset.i; render(lastMatches); }; });
  }

  // Today and tomorrow's bets priced near 1.20 or 1.40, plus a package (several games, one bet).
  // Prices only: no form, injuries or line-ups. The picking itself lives in lib/picks.js.
  const P = globalThis.Picks;
  let band = 1.2, mode = "single", slip = [], dayOff = 0;
  const dayStart = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
  const pickKey = (c) => P.gameKey(c.e);
  function toggleSlip(c) {
    const same = slip.findIndex((x) => pickKey(x) === pickKey(c) && x.sel.label === c.sel.label);
    slip = slip.filter((x) => pickKey(x) !== pickKey(c));   // one bet per game
    if (same < 0) { if (slip.length >= 4) { alert("A package holds up to 4 games."); return; } slip.push(c); }
  }
  function placePackage(stake) {
    const plans = loadPlans(), plan = plans[stake], st = planState(stake, plan);
    if (slip.length < 1) { alert("Tap a game first."); return; }
    if (st.lost || st.pending) { alert("This plan can't take a bet right now."); return; }
    const odds = P.combined(slip);
    plan.bets.push({
      leg: Math.max(0, ...plan.bets.map((x) => x.leg || 0)) + 1, date: new Date().toISOString().slice(0, 10), package: slip.length > 1,
      match: slip.length > 1 ? "Package: " + slip.map((c) => c.e.home + " v " + c.e.away).join(" + ") : slip[0].e.home + " vs " + slip[0].e.away,
      kickoff: slip.map((c) => c.e.commence).sort().pop(),
      selections: slip.map((c) => c.sel), stake: st.bank, odds, result: "pending", returnAmount: 0,
    });
    savePlans(plans);
    slip = []; planFor = null;
    renderPicks(); renderPlans(); renderResults(); showView("plans");
  }
  const LV = { good: "Good", ok: "OK", risky: "Risky" };
  const newsOf = (c) => (globalThis.News && teamNews ? globalThis.News.forEvent(teamNews, c.sel, c.e) : null);
  const readOf = (c) => {   // missing key players cap a pick at OK
    const r = globalThis.Analysis && analysis ? globalThis.Analysis.assess(c.sel, c.e, analysis) : null;
    const n = newsOf(c);
    return r && r.level === "good" && n && n.cap ? { ...r, level: "ok" } : r;
  };
  const rankOf = (c) => { const r = readOf(c); return r ? (r.level === "good" ? 2 : r.level === "ok" ? 1 : -1) : 0; };
  const aiOf = (c) => (globalThis.Check ? globalThis.Check.of(aiChecks, c.sel) : null);
  const aiLine = (c) => { const a = aiOf(c); return a ? `<div class="ai-line ${a.verdict}"><b>${a.title}</b><span>${a.reason}</span>${a.source ? `<a href="${a.source}" target="_blank" rel="noopener">Source</a>` : ""}</div>` : ""; };
  const playable = (c) => { const n = newsOf(c), a = aiOf(c); return !(n && n.drop) && rankOf(c) >= 0 && !(a && a.verdict === "skip"); };
  const plainOf = (sel) => (globalThis.Why ? globalThis.Why.plain(sel) : sel.label);
  let shown = [], whyC = null, whyTeam = "home";

  // Running bets (the phone's own and the AI run's) that the team news has since turned against.
  function warnings() {
    if (!globalThis.News || !teamNews) return [];
    const open = [];
    const plans = loadPlans();
    STAKES.forEach((s) => ((plans[s] && plans[s].bets) || []).forEach((b) => { if (b.result === "pending") open.push({ who: `Your €${s} bet`, bet: b }); }));
    ((pkgRun && pkgRun.bets) || []).forEach((b) => { if (b.result === "pending") open.push({ who: "AI run bet", bet: b }); });
    const out = [];
    open.forEach(({ who, bet }) => (bet.selections || []).forEach((l) => {
      if (!l.kickoff || new Date(l.kickoff) < new Date()) return;
      const n = globalThis.News.forLeg(teamNews, l);
      if (n.drop) out.push({ who, text: `${l.match.replace(" vs ", " v ")}: ${n.lines[0]}` });
    }));
    return out;
  }
  const warnHtml = (list) => (list.length ? `<details class="warnline"><summary>Team news against ${list.length === 1 ? "a running bet" : list.length + " running bets"}</summary>${list.map((w) => `<div>${w.who} · ${w.text}</div>`).join("")}</details>` : "");
  const LEAGUE = { soccer_epl: "Premier League", soccer_spain_la_liga: "La Liga", soccer_germany_bundesliga: "Bundesliga", soccer_italy_serie_a: "Serie A", soccer_uefa_champs_league: "Champions League" };
  const crest = (id) => (id ? `<img class="crest" src="https://media.api-sports.io/football/teams/${+id}.png" alt="">` : "");
  const gameOf = (e) => (globalThis.News && teamNews ? globalThis.News.game(teamNews, e) : null);
  const sideOf = (c) => (c.sel.type === "team_win" && globalThis.Teams.key(c.sel.team) === globalThis.Teams.key(c.e.away) ? "away" : "home");
  function shortWhy(c) {
    const n = newsOf(c), g = gameOf(c.e), a = aiOf(c);
    if (a && a.verdict === "skip") return a.reason || "The AI check said skip";
    if (!(n && n.drop)) return "Weak form and results";
    const gone = (t) => t.out.filter((p) => p.key && !p.doubt).length + (t.rested || []).length;
    const most = g ? Math.max(...(c.sel.type === "team_win" ? [gone(g[sideOf(c)])] : [gone(g.home), gone(g.away)])) : 0;
    return most ? `${most} key players out` : "Key players out";
  }

  function renderPicks() {
    const now = Date.now();
    const upcoming = ((odds && odds.sports && odds.sports.football) || []).filter((e) => new Date(e.commence).getTime() > now);
    const inDay = (n) => upcoming.filter((e) => { const t = new Date(e.commence); return t >= dayStart(n) && t < dayStart(n + 1); });
    const soon = inDay(dayOff);
    const all = P.betsInBand(soon, 1.2).concat(P.betsInBand(soon, 1.4))
      .sort((x, y) => rankOf(y) - rankOf(x) || new Date(x.e.commence) - new Date(y.e.commence));
    const seen = new Set();
    shown = all.filter(playable).filter((c) => { const k = P.gameKey(c.e); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
    const left = all.filter((c) => !playable(c)).filter((c) => { const k = P.gameKey(c.e); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 5);
    slip = slip.filter((c) => upcoming.some((e) => P.gameKey(e) === pickKey(c)));   // drop games that have started
    const isPicked = (c) => slip.some((x) => pickKey(x) === pickKey(c) && x.sel.label === c.sel.label);
    const plans = loadPlans();
    const open = STAKES.filter((s) => { const st = planState(s, plans[s]); return !st.lost && !st.pending && (!planFor || s === planFor); });
    const card = (c, i) => {
      const r = readOf(c), n = newsOf(c), picked = isPicked(c), g = gameOf(c.e);
      const goals = r && /about ([\d.]+) \(line/.exec(r.notes[0] || "");
      const note = n && !n.checked ? "Missing players not checked" : goals ? `${goals[1]} goals expected` : r && r.notes[0];
      return `<div class="pick-card ${picked ? "picked" : ""}">
        <div class="mc-top"><span>${LEAGUE[c.e.sportKey] || "Football"}</span><span>${fmtKick(c.e.commence)}</span></div>
        <div class="mc-team">${badge(crestUrl(c.e.home))}${c.e.home}</div><div class="mc-team">${badge(crestUrl(c.e.away))}${c.e.away}</div>
        <div class="mc-bet"><div><small>Bet</small><b>${plainOf(c.sel)}</b></div><div class="pc-odds">${c.price.toFixed(2)}</div></div>
        <div class="mc-note">${r ? `Rating <b>${LV[r.level]}</b>` : "Not rated"}${i === 0 && note ? ` · ${note}` : ""}</div>${aiLine(c)}
        <div class="mc-btns"><button class="mc-add ${picked ? "on" : i === 0 ? "" : "soft"}" data-idea="${i}">${picked ? "Added · remove" : "Add bet"}</button><button class="mc-why" data-why="${i}">Analysis</button></div>
      </div>`;
    };
    const total = slip.length ? P.combined(slip) : 0;
    const tray = !slip.length ? "" : `<div class="tray">
      <div class="tray-info"><b>${slip.length === 1 ? "1 game" : slip.length + " games together"}</b><span>odds ${total.toFixed(2)}${slip.length > 1 ? " · every game must win" : ""}</span></div>
      <div class="tray-btns">${open.length ? open.map((s) => `<button class="tray-go" data-pkgplan="${s}">Put in €${s}<small>stake ${usd(planState(s, plans[s]).bank)}</small></button>`).join("") : `<span class="tray-no">No plan can take a bet right now.</span>`}</div>
      <button class="link-btn" data-clear>Clear</button>
    </div>`;
    $("pick").innerHTML = `${warnHtml(warnings())}
      <div class="daybar"><button class="sporttab" data-earlier>Earlier days</button>${Array.from({ length: 7 }, (_, n) => `<button class="sporttab ${n === dayOff ? "active" : ""}" data-day="${n}">${n === 0 ? "Today" : n === 1 ? "Tomorrow" : dayStart(n).toLocaleDateString([], { weekday: "short", day: "numeric" })}</button>`).join("")}</div>
      ${planFor ? `<div class="hint">Adding to your <b>€${planFor} plan</b>. Tap one game, or several to play them together.</div>` : ""}
      ${shown.length ? `<h3 class="mini-h">Pick of the day</h3>${card(shown[0], 0)}${shown.length > 1 ? `<h3 class="mini-h">More picks</h3>${shown.slice(1).map((c, i) => card(c, i + 1)).join("")}` : ""}` : `<div class="hint">No good bet on this day. The games are below, for watching, not as tips.</div>`}
      ${left.length ? `<h3 class="mini-h">Not recommended</h3><div class="leftbox">${left.map((c) => { const g = gameOf(c.e); return `<div class="left-row">${crest(g && g[sideOf(c)].id)}<div><b>${plainOf(c.sel)}</b><span>${c.e.home} v ${c.e.away}</span><span>${shortWhy(c)}</span></div><i>${c.price.toFixed(2)}</i></div>`; }).join("")}</div>` : ""}
      <p class="fine">Good and OK come from the table, form, goals and who is missing. They are not a promise.</p>
      ${tray}`;
    if (globalThis.Days) globalThis.Days.today(dayOff);
    if (globalThis.Extras) globalThis.Extras.show(dayOff);
    $("runWarn").innerHTML = warnHtml(warnings().filter((w) => w.who === "AI run bet"));
    const box = $("pick");
    box.querySelectorAll("[data-day]").forEach((x) => { x.onclick = () => { dayOff = +x.dataset.day; renderPicks(); }; });
    box.querySelectorAll("[data-earlier]").forEach((x) => { x.onclick = () => { showView("days"); if (globalThis.Days && globalThis.Days.load) globalThis.Days.load(); }; });
    if ($("daysBack")) $("daysBack").onclick = () => showView("picks");
    box.querySelectorAll("[data-why]").forEach((x) => { x.onclick = () => { whyC = shown[+x.dataset.why]; whyTeam = whyC.sel.type === "team_win" && globalThis.Teams.key(whyC.sel.team) === globalThis.Teams.key(whyC.e.away) ? "away" : "home"; renderWhy(); showView("why"); window.scrollTo(0, 0); }; });
    box.querySelectorAll("[data-idea]").forEach((x) => { x.onclick = () => { toggleSlip(shown[+x.dataset.idea]); renderPicks(); }; });
    box.querySelectorAll("[data-clear]").forEach((x) => { x.onclick = () => { slip = []; renderPicks(); }; });
    box.querySelectorAll("[data-pkgplan]").forEach((x) => { x.onclick = () => placePackage(+x.dataset.pkgplan); });
  }

  // The official pitch position is "row:column", row 1 the goalkeeper. Without one, group by position.
  function pitch(players) {
    const rows = {};
    players.forEach((p) => { const r = p.grid ? +p.grid.split(":")[0] : { G: 1, D: 2, M: 3, F: 4 }[p.pos] || 3; (rows[r] = rows[r] || []).push(p); });
    return Object.keys(rows).sort((a, b) => b - a).map((r) => `<div class="pitch-row">${rows[r]
      .sort((a, b) => (+String(a.grid || "0:0").split(":")[1]) - (+String(b.grid || "0:0").split(":")[1]))
      .map((p) => `<button class="pl" data-player="${p.id}"><img src="https://media.api-sports.io/football/players/${+p.id}.png" alt="" loading="lazy"><span>${p.name.replace(/^\p{Lu}\. /u, "")}</span></button>`).join("")}</div>`).join("");
  }
  function renderWhy() {
    const c = whyC;
    if (!c) return;
    const r = readOf(c), game = globalThis.News && teamNews ? globalThis.News.game(teamNews, c.e) : null;
    const why = globalThis.Why.reasons(c.sel, c.e, analysis, game);
    const side = game && game[whyTeam], eleven = side && side.eleven;
    const out = side ? side.out.filter((p) => p.key || !p.doubt) : [];
    const list = (items) => (items.length ? items.map((t) => `<div class="why-row"><div>${t}</div></div>`).join("") : `<div class="why-row"><div>Nothing on this side.</div></div>`);
    $("why").innerHTML = `<button class="link-btn" data-back>‹ Back</button>
      <div class="pick-card"><div class="pc-top"><div class="pc-name">${plainOf(c.sel)}</div><div class="pc-odds">${c.price.toFixed(2)}</div></div>
        <div class="mc-team">${badge(crestUrl(c.e.home))}${c.e.home}</div><div class="mc-team">${badge(crestUrl(c.e.away))}${c.e.away}</div><div class="mc-note">${fmtKick(c.e.commence)}</div>${r ? `<div class="pc-foot"><span class="tag ${r.level}">${LV[r.level]}</span><span></span></div>` : ""}</div>
      ${aiLine(c)}
      <h3 class="mini-h">Why it could win</h3><div class="leftbox why-yes">${list(why.yes)}</div>
      <h3 class="mini-h">Why it might not</h3><div class="leftbox why-no">${list(why.no)}</div>
      ${game ? `<h3 class="mini-h">Who plays ${eleven ? (eleven.confirmed ? "· confirmed line-up" : "· expected, official line-up 1 hour before") : ""}</h3>
      <div class="daybar">${["home", "away"].map((s) => `<button class="sporttab ${s === whyTeam ? "active" : ""}" data-team="${s}">${game[s].name}</button>`).join("")}</div>
      ${eleven ? `<div class="pitch">${pitch(eleven.players)}</div><div class="hint" id="plInfo">Tap a face to see starts and goals.</div>` : `<div class="hint">No line-up to draw for this team yet.</div>`}
      ${out.length ? `<div class="leftbox">${out.map((p) => `<div class="left-row"><div><b>${p.name}</b><span>${p.doubt ? "doubtful" : p.why}${p.key ? " · regular player" : ""}</span></div></div>`).join("")}</div>` : ""}` : `<div class="hint">No team news for this game yet.</div>`}`;
    const box = $("why");
    box.querySelector("[data-back]").onclick = () => { showView("picks"); };
    box.querySelectorAll("[data-team]").forEach((x) => { x.onclick = () => { whyTeam = x.dataset.team; renderWhy(); }; });
    box.querySelectorAll("[data-player]").forEach((x) => { x.onclick = () => {
      const p = eleven.players.find((q) => q.id === +x.dataset.player);
      $("plInfo").innerHTML = `<b>${p.name}</b> · ${p.starts} start${p.starts === 1 ? "" : "s"}, ${p.goals} goal${p.goals === 1 ? "" : "s"} this season`;
    }; });
  }
  function firstCandidate() {
    const list = curated && curated.picks;
    return list && list[0] ? { match: list[0].match } : null;
  }

  let chart;
  function drawChart(labels, actual, target, flat) {
    const yType = flat ? "linear" : "logarithmic";
    if (chart) {
      chart.data.labels = labels; chart.data.datasets[0].data = target; chart.data.datasets[1].data = actual;
      chart.options.scales.y.type = yType; chart.update(); return;
    }
    chart = new Chart($("bankrollChart"), {
      type: "line",
      data: { labels, datasets: [
        { label: flat ? "Starting bankroll" : "Target", data: target, borderColor: "#7a86a8", borderDash: [5, 4], pointRadius: 0, tension: 0.25, borderWidth: 2 },
        { label: "Bankroll", data: actual, borderColor: "#059669", backgroundColor: "rgba(5,150,105,.12)", fill: true, spanGaps: true, pointRadius: 3, tension: 0.25, borderWidth: 2.5 },
      ]},
      options: { responsive: true, maintainAspectRatio: true,
        plugins: { legend: { labels: { color: "#6b7280", boxWidth: 12, font: { size: 11 } } }, tooltip: { callbacks: { label: (c) => c.dataset.label + ": " + (c.parsed.y == null ? "—" : fmt0(c.parsed.y)) } } },
        scales: { x: { ticks: { color: "#9aa3b2", font: { size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 9 }, grid: { display: false } },
          y: { type: yType, ticks: { color: "#9aa3b2", font: { size: 10 }, callback: (v) => cur + (v >= 1000 ? v / 1000 + "k" : v) }, grid: { color: "#eef1f6" } } } },
    });
  }

  function renderLiveList(matches, watch) {
    const mine = watch ? globalThis.Teams.findMatch(watch.match, matches, watch.kickoff) : null;
    const isMine = (m) => m === mine;
    const meta = (s) => s === "IN_PLAY" || s === "PAUSED" ? { c: "live", l: "Live" } : s === "FINISHED" ? { c: "ft", l: "FT" } : { c: "soon", l: "Soon" };
    $("liveSection").style.display = "";
    const order = { IN_PLAY: 0, PAUSED: 0, TIMED: 1, SCHEDULED: 1, FINISHED: 2 };
    matches = matches.slice().sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3));
    $("live").innerHTML = matches.map((m) => {
      const t = meta(m.status), mine = isMine(m);
      const score = m.homeScore == null ? "–" : `${m.homeScore} – ${m.awayScore}`;
      const upcoming = (m.status === "TIMED" || m.status === "SCHEDULED") && m.utcDate;
      const isLive = m.status === "IN_PLAY" || m.status === "PAUSED";
      const right = upcoming
        ? `<div class="cd" data-kick="${m.utcDate}">…</div><span class="badge soon">Soon</span>`
        : `<div class="score">${score}</div><span class="badge ${t.c}">${t.l}</span>`;
      const track = isLive ? `<a class="livelink" href="https://www.google.com/search?q=${encodeURIComponent(m.home + " vs " + m.away + " live")}" target="_blank" rel="noopener">▶ Watch / live tracker</a>` : "";
      return `<div class="match ${mine ? "mine" : ""}"><div class="teams">${m.home} <span class="sub">vs</span> ${m.away}${mine ? ' <span class="sub">· your bet</span>' : ""}${track}</div><div style="text-align:right">${right}</div></div>`;
    }).join("");
    const mineMatch = matches.find(isMine), host = $("activeLive");
    if (mineMatch && host && mineMatch.homeScore != null) {
      const t = meta(mineMatch.status);
      host.innerHTML = `<div class="live-score-pill">${t.l}${t.c === "live" && mineMatch.minute ? " " + mineMatch.minute : ""}: ${mineMatch.home} ${mineMatch.homeScore} – ${mineMatch.awayScore} ${mineMatch.away}</div>`;
    }
  }

  // ---- insights / next-up content ----
  function renderInsights(matches) {
    const fin = matches.filter((m) => m.status === "FINISHED" && m.homeScore != null);
    const n = fin.length;
    const stat = (label, val) => `<div class="card"><div class="v">${val}</div><div class="l">${label}</div></div>`;
    if (!n) { $("insightStats").innerHTML = stat("Matches", "—") + stat("Avg goals", "—"); }
    else {
      const tot = fin.map((m) => m.homeScore + m.awayScore);
      const avg = (tot.reduce((a, b) => a + b, 0) / n);
      const pct = (k) => Math.round((tot.filter(k).length / n) * 100) + "%";
      const btts = Math.round(fin.filter((m) => m.homeScore > 0 && m.awayScore > 0).length / n * 100) + "%";
      $("insightStats").innerHTML =
        stat("Matches", n) + stat("Avg goals", avg.toFixed(2)) +
        stat("Over 1.5", pct((t) => t > 1.5)) + stat("Over 2.5", pct((t) => t > 2.5)) +
        stat("BTTS", btts) + stat("Under 2", pct((t) => t < 2));
    }
    $("learn").innerHTML =
      "Patterns this tournament: <b>favourite vs debutant → goals flow</b> (Germany 7-1, Canada 6-0). " +
      "<b>Blowouts run clean & low-foul</b> (Germany 7-1 had 0 cards, 11 fouls) — so avoid over-cards/fouls in mismatches. " +
      "Deep-defending minnows can frustrate (Spain 0-0 Cape Verde) — keep goal lines at 1.5. " +
      "Single markets across different matches always combine; same-match combos need a Bet Builder.";
  }
  function renderNextUp() {
    const items = [
      ["World Cup 2026 — knockouts", "After the group stage (ends ~27 Jun): Round of 32 → Final on 19 Jul. The Model keeps running on these."],
      ["Pre-season friendlies", "Late Jul 2026 — low value, usually skipped."],
      ["Top-5 European leagues restart", "Premier League, La Liga, Serie A, Ligue 1 (~14–17 Aug), Bundesliga (~late Aug) — 2026-27 season."],
      ["UEFA Super Cup", "Early Aug 2026 — one-off, decent spot."],
      ["UEFA Champions League", "League phase from ~mid-Sep 2026 — high-volume, well-priced markets return."],
    ];
    $("nextup").innerHTML = `<div class="card reality" style="margin-bottom:12px">When the World Cup ends I'll point the feed + picks at the next competition — history and learnings carry over. Likely first: <b>the Premier League / La Liga from mid-August</b>, then the Champions League.</div>` +
      items.map((i) => `<div class="nextcard"><div class="nt">${i[0]}</div><div class="nd">${i[1]}</div></div>`).join("");
  }

  // ---- sure-bet / arbitrage calculator ----
  let calcN = 2;
  function renderCalc() {
    const oddInputs = Array.from({ length: calcN }).map((_, i) =>
      `<label>Odds ${String.fromCharCode(65 + i)}<input class="inp calcodd" inputmode="decimal" placeholder="${i === 0 ? "1.90" : i === 1 ? "2.10" : "3.40"}"></label>`).join("");
    $("calc").innerHTML = `
      <div class="card">
        <div class="calc-toggle">
          <button class="ctab ${calcN === 2 ? "active" : ""}" data-n="2">2 outcomes (win/loss)</button>
          <button class="ctab ${calcN === 3 ? "active" : ""}" data-n="3">3 outcomes (1 X 2)</button>
        </div>
        <div class="calc-grid">${oddInputs}<label>Total stake (${cur})<input id="calcStake" class="inp" inputmode="decimal" value="100"></label></div>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:.74rem;color:var(--muted);margin-bottom:12px">Or: target guaranteed profit (${cur}) — optional, overrides stake<input id="calcTarget" class="inp" inputmode="decimal" placeholder="e.g. 20"></label>
        <button id="calcBtn" class="place-btn">Calculate split</button>
        <div id="calcOut" class="calc-out"></div>
      </div>`;
    $("calc").querySelectorAll(".ctab").forEach((b) => { b.onclick = () => { calcN = +b.dataset.n; renderCalc(); }; });
    $("calcBtn").onclick = doCalc;
  }
  function doCalc() {
    const odds = Array.from(document.querySelectorAll(".calcodd")).map((el) => parseFloat((el.value || "").replace(",", ".")));
    if (odds.some((o) => !(o > 1))) { $("calcOut").innerHTML = `<div class="whyrisk">Enter every odds (greater than 1).</div>`; return; }
    const inv = odds.map((o) => 1 / o), sum = inv.reduce((a, b) => a + b, 0), arb = sum < 1;
    const target = parseFloat(($("calcTarget").value || "").replace(",", "."));
    let stake = parseFloat(($("calcStake").value || "").replace(",", "."));
    let derived = false;
    if (target > 0) {
      if (!arb) { $("calcOut").innerHTML = `<div class="verdict lost">A guaranteed ${fmt(target)} is impossible with these odds</div><div class="why">Combined implied probability is <b>${(sum * 100).toFixed(2)}%</b> (over 100%). A guaranteed profit only exists when it's under 100% — get each side's best price from <b>different</b> bookmakers.</div>`; return; }
      stake = target * sum / (1 - sum); // total stake needed to net `target`
      derived = true;
    }
    if (!(stake > 0)) { $("calcOut").innerHTML = `<div class="whyrisk">Enter a stake, or a target profit.</div>`; return; }
    const ret = stake / sum, profit = ret - stake, roi = profit / stake * 100;
    const rows = odds.map((o, i) => {
      const s = stake * inv[i] / sum;
      return `<div class="crow"><span>Outcome ${String.fromCharCode(65 + i)} @ ${o.toFixed(2)}</span><b>${fmt(s)} <span class="sub">(${(inv[i] / sum * 100).toFixed(1)}%)</span></b></div>`;
    }).join("");
    $("calcOut").innerHTML = `
      <div class="crow"><span>${derived ? "Total stake to place (for " + fmt(target) + " profit)" : "Total stake"}</span><b>${fmt(stake)}</b></div>
      ${rows}
      <div class="crow tot"><span>Pays back (any result)</span><b>${fmt(ret)}</b></div>`;
    $("calcOut").innerHTML += `
      <div class="verdict ${arb ? "won" : "lost"}">${arb
        ? `SURE BET ✓ — guaranteed profit ${fmt(profit)} (+${roi.toFixed(2)}%)`
        : `Not a sure bet — locks a ${profit < 0 ? "loss" : "result"} of ${fmt(profit)} (${roi.toFixed(2)}%)`}</div>
      <div class="why">Combined implied probability = <b>${(sum * 100).toFixed(2)}%</b>. ${arb
        ? "Under 100% → the edge is yours."
        : `Over 100% → that ${((sum - 1) * 100).toFixed(2)}% is the bookmaker margin you can't beat on one book. A true sure bet needs each outcome's best price from <b>different</b> bookmakers.`}</div>`;
  }
  function renderArbScan() {
    const evs = (odds && odds.sports && odds.sports.football) || [];
    const arbs = [];
    evs.forEach((e) => {
      const entries = Object.entries(e.best || {}).filter(([, v]) => oddPrice(v) > 1);
      if (entries.length >= 2) { const sum = entries.reduce((a, [, v]) => a + 1 / oddPrice(v), 0); if (sum < 1) arbs.push({ e, entries, sum }); }
    });
    $("arbScan").innerHTML = arbs.length
      ? arbs.map((a) => {
          const rows = a.entries.map(([name, v]) => {
            const s = 100 * (1 / oddPrice(v)) / a.sum;
            const bk = oddBook(v) ? ` <span class="sub">@ ${oddBook(v)}</span>` : "";
            return `<div class="crow"><span>${name} (${(+oddPrice(v)).toFixed(2)})${bk}</span><b>€${s.toFixed(2)}</b></div>`;
          }).join("");
          return `<div class="card" style="margin-bottom:10px"><div class="bet-match">${a.e.home} v ${a.e.away}</div>${rows}<div class="verdict won">Stake €100 → guaranteed +€${(100 / a.sum - 100).toFixed(2)} (+${((1 / a.sum - 1) * 100).toFixed(2)}%)</div></div>`;
        }).join("")
      : `<div class="card" style="font-size:.85rem;color:var(--muted)">No sure bets in the current odds right now. (Best prices come from one feed/region — real arbs need several bookmakers and rarely last more than minutes.)</div>`;
  }

  // ---- menu drawer + view navigation ----
  function setupMenu() {
    const drawer = $("drawer"), overlay = $("overlay"), burger = $("menuBtn");
    const open = () => { drawer.classList.add("open"); overlay.classList.add("open"); burger.classList.add("open"); };
    const close = () => { drawer.classList.remove("open"); overlay.classList.remove("open"); burger.classList.remove("open"); };
    if (burger.addEventListener) burger.addEventListener("click", () => (drawer.classList.contains("open") ? close() : open()));
    if (overlay.addEventListener) overlay.addEventListener("click", close);
    const x = $("drawerClose"); if (x.addEventListener) x.addEventListener("click", close);
    document.querySelectorAll(".navitem").forEach((btn) => {
      btn.addEventListener("click", () => {
        const v = btn.dataset.view;
        planFor = null;
        renderPicks();
        showView(v);
        close();
      });
    });
  }

  function updateCountdowns() {
    renderHealth();
    const now = Date.now();
    document.querySelectorAll(".cd").forEach((el) => {
      const t = new Date(el.dataset.kick).getTime();
      let s = Math.floor((t - now) / 1000);
      if (s <= 0) {
        // Past kick-off: replace the whole "Kicks off in …" line (it used to read "Kicks off in kicking off").
        const line = el.closest(".cd-line");
        if (line) line.textContent = "Kicking off now";
        else el.textContent = "kicking off";
        return;
      }
      const d = Math.floor(s / 86400); s -= d * 86400;
      const h = Math.floor(s / 3600); s -= h * 3600;
      const m = Math.floor(s / 60); s -= m * 60;
      el.textContent = (d ? d + "d " : "") + (h || d ? h + "h " : "") + m + "m " + String(s).padStart(2, "0") + "s";
    });
  }

  // =====================================================================
  //  BET BUILDER (tap a game -> pick markets -> place into your attempt)
  // =====================================================================
  function activeLocalAttempt() {
    const locals = loadLocal();
    for (let i = locals.length - 1; i >= 0; i--) if ((locals[i].status || "active") === "active") return { att: locals[i], all: locals, idx: i };
    return null;
  }
  function attemptBankroll(att) {
    let bank = att.startingBankroll;
    for (const b of att.bets || []) {
      if (b.result === "won") bank = b.returnAmount;
      else if (b.result === "lost") { bank = 0; break; }
    }
    return bank;
  }

  // ---- the three $ plans: each compounds its own money, saved on this phone ----
  const PLAN_KEY = "md_plans_v1";
  const STAKES = [10, 50, 100], TARGETS = [1.2, 1.4];
  let planFor = null; // stake of the plan the next bet goes into (null = the normal run)
  const usd = (n) => "€" + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function loadPlans() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(PLAN_KEY)) || {}; } catch {}
    STAKES.forEach((s) => { if (!saved[s]) saved[s] = { target: 1.2, bets: [] }; });
    return saved;
  }
  const savePlans = (p) => localStorage.setItem(PLAN_KEY, JSON.stringify(p));
  function planState(stake, plan) {
    let bank = stake, won = 0, lost = false, pending = null;
    for (const b of plan.bets) {
      const e = effectiveResult(b, lastMatches);
      if (e.result === "won") { bank = Math.round(e.ret * 100) / 100; won++; }
      else if (e.result === "lost") { bank = 0; lost = true; }
      else pending = b;
    }
    return { bank, won, lost, pending };
  }
  document.querySelectorAll(".tab").forEach((b) => { b.onclick = () => { planFor = null; renderPicks(); renderResults(); showView(b.dataset.view); }; });
  // What is happening with each game of a bet, from the same feed the app settles with.
  // A team's badge: from the team news (API-Sports) or, for the big five leagues, football-data.
  function crestUrl(name) {
    if (!name) return "";
    const key = globalThis.Teams.key(name);
    for (const x of (teamNews && teamNews.games) || []) for (const t of [x.home, x.away]) if (t && globalThis.Teams.key(t.name) === key) return `https://media.api-sports.io/football/teams/${+t.id}.png`;
    const id = analysis && analysis.byKey && analysis.byKey[key];
    return id ? `https://crests.football-data.org/${+id}.png` : (globalThis.Badges ? globalThis.Badges.known(name) : "");
  }
  const badge = (u) => (u ? `<img class="crest" src="${u}" alt="" onerror="this.remove()">` : "");
  // What has to happen for this pick, in plain words; with the score, what is still missing.
  function needs(sel, m, live) {
    const goals = live && m.homeScore != null ? m.homeScore + m.awayScore : null, line = Number(sel.line);
    if (sel.type === "team_win") return sel.team + " to win";
    if (sel.type === "double_chance") return sel.team + " to win or draw";
    if (sel.type === "draw") return "a draw";
    if (sel.type === "btts") return "both teams to score";
    if (sel.type === "no_draw") return "a winner, not a draw";
    if (sel.type === "scorer") return sel.team + " to score";
    const x = /^(corners|cards|yellows)_(over|under)$/.exec(sel.type || "");
    if (x) return (x[2] === "over" ? "over " : "under ") + Number(sel.line) + " " + (x[1] === "yellows" ? "yellow cards" : x[1]) + (m && m.facts && m.facts[x[1]] != null ? " (now " + m.facts[x[1]] + ")" : "");
    if (sel.type === "over_goals") { const n = Math.floor(line) + 1 - (goals || 0); return goals == null ? n + " goals or more" : n + " more goal" + (n === 1 ? "" : "s"); }
    if (sel.type === "under_goals") { const n = Math.ceil(line) - 1 - (goals || 0); return goals == null ? n + " goals or fewer" : n > 0 ? "no more than " + n + " more goal" + (n === 1 ? "" : "s") : "no more goals"; }
    return plainOf(sel);
  }
  function betView(bet, matches) {
    return (bet.selections || []).map((s) => {
      const sel = typeof s === "string" ? { label: s } : s;
      const name = sel.match || bet.match, kick = sel.kickoff || bet.kickoff;
      const m = name ? globalThis.Teams.findMatch(name, matches, kick) : null;
      const state = legState(sel, m);
      const live = !!m && (m.status === "IN_PLAY" || m.status === "PAUSED");
      const score = m && m.homeScore != null && m.awayScore != null ? m.homeScore + "-" + m.awayScore : "";
      const minute = live && m.minute ? " · " + m.minute : "";
      const [home, away] = (name || "").split(" vs ");
      const started = kick && new Date(kick).getTime() <= Date.now();
      const overdue = kick && Date.now() - new Date(kick).getTime() > 3 * 3600000;
      let cls = "wait", chip = "Kicks off " + (kick ? new Date(kick).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "");
      if (state === "manual") { cls = "man"; chip = "Settle by hand"; }
      else if (state === "hit") { cls = "hit"; chip = live ? "Hit so far " + score + minute : "Won " + score; }
      else if (state === "miss") { cls = "miss"; chip = "Lost " + score; }
      else if (live) { cls = "live"; chip = "Live " + score + minute; }
      else if (!m && started) { cls = overdue ? "nf" : "wait"; chip = overdue ? "Game not found in results" : "Started, waiting for score"; }
      else if (m && started && !live) { cls = "wait"; chip = "Waiting for result"; }
      const gameName = (sel.match || bet.match || "").replace(" vs ", " v ");
      const logos = [(m && m.homeLogo) || crestUrl(home), (m && m.awayLogo) || crestUrl(away)];
      return { label: plainOf(sel), need: needs(sel, m, live), live, minute: live ? m.minute || (m.status === "PAUSED" ? "HT" : "") : "", goals: (m && m.goals) || [], found: !!m, id: (m && m.id) || "", game: gameName, cls, chip, kick, logos, score: live || m && m.status === "FINISHED" ? score : "", nf: cls === "nf" || cls === "man" };
    });
  }
  const legRows = (views) => views.map((v) => `<div class="pleg ${v.cls}"><span class="pdot"></span><div class="pl-t"><b>${v.label}</b><small>${(v.logos || []).map(badge).join("")}${v.game}</small></div><em>${v.chip}</em></div>`).join("");
  // Deps for the one "My bets" list (slips.js).
  const planBets = () => { const p = loadPlans(); return STAKES.flatMap((stake) => p[stake].bets.map((bet) => ({ stake, bet, result: effectiveResult(bet, lastMatches).result }))); };
  const planSummaries = () => { const p = loadPlans(); return STAKES.map((stake) => { const st = planState(stake, p[stake]); return { stake, bank: st.bank, won: st.won, lost: st.lost, pending: !!st.pending }; }); };
  function handPlan(stake, res) {
    const p = loadPlans();
    if (String(res).startsWith("remove:")) { p[stake].bets = p[stake].bets.filter((b) => String(b.leg) !== res.slice(7)); savePlans(p); renderPlans(); renderResults(); return; }
    const bet = planState(stake, p[stake]).pending;
    if (!bet) return;
    bet.result = res; bet.returnAmount = res === "won" ? Math.round(bet.stake * bet.odds * 100) / 100 : 0;
    savePlans(p); renderPlans(); renderResults();
  }
  function resetPlan(stake) { const p = loadPlans(); p[stake].bets = []; savePlans(p); renderPlans(); renderResults(); }
  function choosePlan(stake) { planFor = stake; dayOff = 0; renderPicks(); showView("picks"); window.scrollTo(0, 0); }
  function renderPlans() {
    if (globalThis.Slips) { globalThis.Slips.render(); return; }
    const plans = loadPlans();
    const standalone = typeof matchMedia === "function" && (matchMedia("(display-mode: standalone)").matches || navigator.standalone);
    const hint = standalone ? "" : `<div class="hint"><b>Tip:</b> add this page to your Home Screen (Share, then “Add to Home Screen”) and always open it from there. Your bets are kept on this phone.</div>`;
    $("plans").innerHTML = hint + STAKES.map((s) => {
      const plan = plans[s], st = planState(s, plan), t = plan.target;
      const chance = (n) => Math.round(Math.pow(1 / t, n) * 100);
      const dots = Array.from({ length: 10 }, (_, i) => `<i class="${i < st.won ? "on" : st.pending && i === st.won ? "wait" : st.lost && i === st.won ? "off" : ""}"></i>`).join("");
      const state = st.lost
        ? `<div class="verdict lost">Lost. Tap “Start again” to retry.</div>`
        : st.pending
          ? (() => {
              const pb = st.pending, views = betView(pb, lastMatches), hit = views.filter((v) => v.cls === "hit").length;
              const upd = feedUpdatedAt ? new Date(feedUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
              return `<div class="pend">
                <div class="pend-head"><b>${pb.package ? "Package · " + views.length + " games" : pb.match}</b><span>odds ${pb.odds.toFixed(2)}</span></div>
                <div class="pend-money">Stake ${usd(pb.stake)} · returns <b>${usd(pb.stake * pb.odds)}</b> if ${views.length > 1 ? "all win" : "it wins"}</div>
                <div class="pend-sum">${hit} of ${views.length} won so far${upd ? " · scores as of " + upd : ""}</div>
                ${legRows(views)}
                ${views.some((v) => v.nf) ? `<div class="pend-hand">Can't settle it automatically? <button class="link-btn inline" data-hand="${s}|won">I won</button> · <button class="link-btn inline" data-hand="${s}|lost">I lost</button></div>` : ""}
              </div>`;
            })()
          : `<button class="place-btn" data-planbet="${s}">Choose a bet · ${usd(st.bank)}</button>`;
      return `<article class="plan ${st.lost ? "is-lost" : ""}">
        <header class="plan-head">
          <div><div class="plan-name">€${s} plan</div><div class="plan-bank">${usd(st.bank)}</div></div>
          <div class="plan-won">${st.won ? st.won + (st.won === 1 ? " win" : " wins") + " in a row" : "Not started"}</div>
        </header>
        ${state}
        ${plan.bets.length > (st.pending ? 1 : 0) ? `<details class="plan-hist"><summary>Earlier bets (${plan.bets.length - (st.pending ? 1 : 0)})</summary>${plan.bets.filter((b) => b !== st.pending).map((b) => {
          const e = effectiveResult(b, lastMatches);
          const out = e.result === "won" ? `<b class="w">Won ${usd(e.ret)}</b>` : e.result === "lost" ? `<b class="l">Lost ${usd(b.stake)}</b>` : `<b>Waiting</b>`;
          const what = b.package ? "Package: " + b.selections.map((l) => l.label).join(" + ") : b.match + ": " + b.selections.map((l) => l.label).join(" + ");
          const views = betView(b, lastMatches);
          const when = b.date ? new Date(b.date + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short" }) : "";
          return `<div class="hist-row"><div><b>${b.package ? "Package · " + views.length + " games" : b.match}</b></div><small>${when} · Stake ${usd(b.stake)} at ${b.odds.toFixed(2)}</small>${out}<div class="hist-legs">${legRows(views)}</div></div>`;
        }).join("")}</details>` : ""}
        ${plan.bets.length ? `<button class="link-btn" data-planreset="${s}">Start again</button>` : ""}
      </article>`;
    }).join("");
    $("plans").querySelectorAll("[data-hand]").forEach((b) => { b.onclick = () => {
      const [stake, res] = b.dataset.hand.split("|"), p = loadPlans(), bets = p[stake].bets, bet = bets[bets.length - 1];
      if (!bet || !confirm("Mark this bet as " + res.toUpperCase() + "? This is final.")) return;
      bet.result = res; bet.returnAmount = res === "won" ? Math.round(bet.stake * bet.odds * 100) / 100 : 0;
      savePlans(p); renderPlans(); renderResults();
    }; });
    $("plans").querySelectorAll("[data-planreset]").forEach((b) => { b.onclick = () => { if (!confirm("Start this plan again? Its bets are cleared from this phone.")) return; const p = loadPlans(); p[b.dataset.planreset].bets = []; savePlans(p); renderPlans(); renderResults(); }; });
    $("plans").querySelectorAll("[data-planbet]").forEach((b) => { b.onclick = () => { planFor = +b.dataset.planbet; dayOff = 0; renderPicks(); showView("picks"); }; });
  }
  // The AI package run: 2-3 games together every round, compounding, from the state the job keeps.
  function renderPkgRun() {
    const el = $("pkgRun"); if (!el) return;
    const r = pkgRun;
    if (!r) { el.innerHTML = `<div class="card pkgrun"><div class="pk-title">AI package run</div><p class="fine">Starts with the next update. Each round the AI plays 2 to 3 games together, putting the whole bank on it, for up to 10 wins in a row. A single miss ends the run.</p></div>`; return; }
    let bank = r.start; r.bets.forEach((b) => { if (b.result === "won") bank = b.returnAmount; else if (b.result === "lost") bank = 0; });
    const wins = r.bets.filter((b) => b.result === "won").length, cur = r.bets.find((b) => b.result === "pending");
    const past = (r.history || []).reduce((a, x) => a + 1, 0);
    let curHtml = `<p class="fine">Waiting for the next round. A package is placed as soon as there are prices for 2 to 3 games kicking off soon.</p>`;
    if (cur) {
      const views = betView(cur, lastMatches), hit = views.filter((v) => v.cls === "hit").length;
      curHtml = `<div class="pend"><div class="pend-head"><b>Round ${cur.leg}: ${views.length} games</b><span>odds ${cur.odds.toFixed(2)}</span></div>
        <div class="pend-money">Stake ${usd(cur.stake)} · returns <b>${usd(cur.stake * cur.odds)}</b> if all win</div>
        <div class="pend-sum">${hit} of ${views.length} won so far</div>${legRows(views)}</div>`;
    }
    const done = r.bets.filter((b) => b.result !== "pending").reverse().map((b) => `<div class="pk-row"><span>Round ${b.leg} · ${b.selections.length} games at ${b.odds.toFixed(2)}</span><b class="${b.result === "won" ? "w" : b.result === "lost" ? "l" : ""}">${b.result === "won" ? "Won " + usd(b.returnAmount) : b.result === "lost" ? "Lost " + usd(b.stake) : "Stake back"}</b></div>`).join("");
    el.innerHTML = `<div class="card pkgrun"><div class="pk-title">AI package run <span>run ${r.run}</span></div>
      <div class="pk-bank">${usd(bank)}</div><div class="pk-sub">${wins} of ${r.target} wins · started with ${usd(r.start)}${past ? " · " + past + " earlier run" + (past > 1 ? "s" : "") : ""}</div>
      ${curHtml}${done ? `<details class="plan-hist"><summary>Rounds so far (${r.bets.filter((b) => b.result !== "pending").length})</summary>${done}</details>` : ""}
      ${(r.history || []).length ? `<div class="pk-hist">Earlier runs: ${r.history.map((x) => x.wins + " win" + (x.wins === 1 ? "" : "s")).join(", ")}</div>` : ""}</div>`;
  }
  // How the sent picks have done, under the list.
  function renderResults() {
    const el = $("planResults"); if (!el) return;
    if (globalThis.Slips) globalThis.Slips.render();
    const tr = trackRecord, line = (name, r) => { const n = r ? r.won + r.lost : 0; return n ? `<div class="tr-row"><span>${name}</span><b>${r.won} of ${n} won</b><em>${Math.round((100 * r.won) / n)}%</em></div>` : ""; };
    const trN = tr ? ["good", "ok", "risky", "none", "package"].reduce((a, k) => a + ((tr[k] && tr[k].won + tr[k].lost) || 0), 0) : 0;
    const trackBox = `<div class="track"><h3>How the picks have done</h3>${trN ? `${line("Good", tr.good)}${line("OK", tr.ok)}${line("Risky", tr.risky)}${line("Untagged", tr.none)}${line("Packages", tr.package)}<p class="fine">${trN} picks since ${tr.since}. Telegram's morning picks only. Under about 30 picks this says very little. If Good doesn't beat Risky over time, the tag is not worth trusting.</p>` : `<p class="fine">Counting starts with the next morning's Telegram picks. Each pick is saved with its tag and its result, so you can see whether Good really beats Risky.</p>`}</div>`;
    el.innerHTML = trackBox;
  }
  function showView(v) {
    const tab = v === "days" || v === "why" ? "picks" : v;   // the earlier-days and why pages belong to Matches
    document.querySelectorAll(".navitem, .tab").forEach((b) => b.classList.toggle("active", b.dataset.view === tab));
    document.querySelectorAll(".view").forEach((s) => s.classList.toggle("active", s.id === "view-" + v));
    window.scrollTo({ top: 0 });
  }

  const SPORTS = [["football", "Football"]];   // football only
  let sportView = "football";
  function fmtKick(iso) {
    if (!iso) return "";
    const d = new Date(iso); const now = Date.now();
    const opts = { weekday: "short", hour: "2-digit", minute: "2-digit" };
    return d.getTime() > now ? d.toLocaleString([], opts) : "started";
  }
  const oddPrice = (v) => (v && typeof v === "object") ? v.price : v;  // supports old (number) & new ({price,book}) shapes
  const oddBook = (v) => (v && typeof v === "object") ? v.book : "";
  function bestOddsStr(best) {
    if (!best) return "";
    const vals = Object.entries(best).map(([k, v]) => `${k.length > 12 ? k.slice(0, 12) + "…" : k} ${(+oddPrice(v)).toFixed(2)}`);
    return vals.slice(0, 3).join("  ·  ");
  }
  const LEAGUES = { soccer_epl: "Premier League", soccer_uefa_champs_league: "Champions League", soccer_spain_la_liga: "La Liga", soccer_germany_bundesliga: "Bundesliga", soccer_italy_serie_a: "Serie A" };
  // Real price for ONE pick from odds.json, or null. Two picks on the same game are not
  // simply multiplied by bookmakers, so combined bets are left for you to type.
  function priceFor(m, legs) {
    if (legs.length !== 1) return null;
    const l = legs[0];
    let v = null;
    if (l.type === "team_win") v = m.best && m.best[l.team];
    else if (l.type === "draw") v = m.best && m.best.Draw;
    else if (l.type === "over_goals" || l.type === "under_goals") {
      const t = m.totals && m.totals[String(l.line)];
      v = t && t[l.type === "over_goals" ? "over" : "under"];
    }
    return v && oddPrice(v) > 1 ? { price: +oddPrice(v), book: oddBook(v) } : null;
  }
  let draftMatch = null, autoOdds = "";
  function fillOdds() {
    const box = $("oddsIn"), note = $("oddsNote");
    const p = draftMatch ? priceFor(draftMatch, draftLegs) : null;
    const untouched = box.value === "" || box.value === autoOdds; // never overwrite what you typed
    if (untouched) { autoOdds = p ? p.price.toFixed(2) : ""; box.value = autoOdds; }
    if (p) {
      const at = odds && odds.updatedAt ? new Date(odds.updatedAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
      note.textContent = `Best price ${p.price.toFixed(2)}${p.book ? " at " + p.book : ""}${at ? ", checked " + at : ""}. Check your bookmaker before you bet.`;
    } else {
      note.textContent = draftLegs.length ? "No real price for this bet. Type your bookmaker's odds." : "";
    }
  }
  function renderBuilder(matches) {
    // sport tab bar
    $("sportTabs").innerHTML = "";

    // events for the selected sport: from odds.json; football falls back to the live (WC) feed
    let events = (odds && odds.sports && odds.sports[sportView]) ? odds.sports[sportView].filter((e) => new Date(e.commence).getTime() > Date.now()) : [];
    if (sportView === "football" && !events.length) {
      events = matches.filter((m) => m.status === "TIMED" || m.status === "SCHEDULED")
        .map((m) => ({ home: m.home, away: m.away, commence: m.utcDate, best: null }));
    }
    if (!events.length) {
      $("builder").innerHTML = `<div class="card" style="font-size:.88rem;color:var(--muted)">No upcoming events for ${SPORTS.find((s) => s[0] === sportView)[1]} right now.</div>`;
      return;
    }
    $("builder").innerHTML = events.map((e, i) =>
      `<button class="gamebtn" data-i="${i}">
        <span><span class="g-teams">${e.home} <span class="sub">v</span> ${e.away}</span>
        <span class="g-meta">${fmtKick(e.commence)}${LEAGUES[e.sportKey] ? " · " + LEAGUES[e.sportKey] : ""}${e.best ? " · " + bestOddsStr(e.best) : ""}</span></span>
        <span class="go">＋ bet</span>
      </button>`).join("");
    $("builder").querySelectorAll(".gamebtn").forEach((b) => { b.onclick = () => openBuilder(events[+b.dataset.i]); });
  }

  let draftLegs = [];
  function openBuilder(m) {
    draftLegs = []; draftMatch = m; autoOdds = "";
    const chip = (label, attrs) => `<button class="mchip" ${attrs}>${label}</button>`;
    const html = `
      <div class="modal-head">
        <div class="modal-title">${m.home} vs ${m.away}</div>
        <button class="modal-x" id="mClose">✕</button>
      </div>
      <div class="modal-scroll">
        <div class="mkt"><div class="mkt-l">Result (1 X 2)</div>
          ${chip("1 · " + m.home, `data-t="team_win" data-team="${m.home}" data-lab="${m.home} to win"`)}
          ${chip("X · Draw", `data-t="draw" data-lab="Draw"`)}
          ${chip("2 · " + m.away, `data-t="team_win" data-team="${m.away}" data-lab="${m.away} to win"`)}
        </div>
        <div class="mkt"><div class="mkt-l">Double chance</div>
          ${chip("1X", `data-t="double_chance" data-team="${m.home}" data-lab="${m.home} or draw (1X)"`)}
          ${chip("12", `data-t="no_draw" data-lab="No draw (12)"`)}
          ${chip("X2", `data-t="double_chance" data-team="${m.away}" data-lab="${m.away} or draw (X2)"`)}
        </div>
        <div class="mkt"><div class="mkt-l">Goals</div>
          ${[0.5, 1.5, 2.5, 3.5].map((l) => chip("Over " + l, `data-t="over_goals" data-line="${l}" data-lab="Over ${l} goals"`)).join("")}
          ${[2.5, 3.5].map((l) => chip("Under " + l, `data-t="under_goals" data-line="${l}" data-lab="Under ${l} goals"`)).join("")}
          ${chip("BTTS", `data-t="btts" data-lab="Both teams to score"`)}
        </div>
        <div class="mkt"><div class="mkt-l">Cards (manual)</div>
          ${[2.5, 3.5, 4.5].map((l) => chip("Over " + l, `data-t="cards" data-manual="1" data-lab="Over ${l} cards"`)).join("")}
        </div>
        <div class="mkt"><div class="mkt-l">Corners (manual)</div>
          ${[7.5, 8.5, 9.5, 10.5].map((l) => chip("Over " + l, `data-t="corners" data-manual="1" data-lab="Over ${l} corners"`)).join("")}
        </div>
        <div class="mkt"><div class="mkt-l">Custom</div>
          <div class="custom-row"><input id="customIn" class="inp" placeholder="e.g. Mbappé to score" /><button id="customAdd" class="addbtn">Add</button></div>
        </div>
        <div class="draft"><div class="mkt-l">Your legs</div><div id="draftList" class="draft-list"></div></div>
        <div class="place-row">
          <label>Odds<input id="oddsIn" class="inp" inputmode="decimal" placeholder="1.40" /></label>
          <label>Stake (${cur})<input id="stakeIn" class="inp" inputmode="decimal" /></label>
        </div>
        <button id="placeBtn" class="place-btn">Place bet</button>
        <div class="place-note" id="oddsNote"></div>
        <div class="place-note" id="placeNote"></div>
      </div>`;
    $("modalCard").innerHTML = html;
    $("modal").style.display = "flex";

    const act = planFor ? null : activeLocalAttempt();
    if (planFor) {
      const plan = loadPlans()[planFor], bank = planState(planFor, plan).bank;
      $("stakeIn").value = bank.toFixed(2);
      $("stakeIn").readOnly = true;
      const label = $("stakeIn").parentElement; if (label && label.firstChild) label.firstChild.textContent = "Stake (€)";
      $("placeNote").textContent = `Placing into the €${planFor} plan: ${usd(bank)}. You chose odds of about ${plan.target.toFixed(2)}.`;
    } else {
    $("stakeIn").value = act ? attemptBankroll(act.att).toFixed(2) : "";
    $("placeNote").textContent = act ? `Placing into ${act.att.label} (bankroll ${fmt(attemptBankroll(act.att))}).` : "Tip: tap “New run” first, then add bets.";
    }

    $("modalCard").querySelectorAll(".mchip").forEach((b) => {
      b.onclick = () => {
        const d = b.dataset;
        const sel = { label: d.lab, type: d.t };
        if (d.team) sel.team = d.team;
        if (d.line) sel.line = parseFloat(d.line);
        if (d.manual) sel.manual = true;
        draftLegs.push(sel); renderDraft();
      };
    });
    $("customAdd").onclick = () => { const v = $("customIn").value.trim(); if (v) { draftLegs.push({ label: v, type: "other", manual: true }); $("customIn").value = ""; renderDraft(); } };
    $("mClose").onclick = closeModal;
    $("modal").onclick = (e) => { if (e.target === $("modal")) closeModal(); };
    $("placeBtn").onclick = () => placeBet(m);
    renderDraft();
  }
  function renderDraft() {
    const el = $("draftList"); if (!el) return;
    el.innerHTML = draftLegs.length
      ? draftLegs.map((l, i) => `<span class="dchip">${l.label}<b data-i="${i}">✕</b></span>`).join("")
      : `<span class="sub">No legs yet — tap markets above.</span>`;
    fillOdds();
    el.querySelectorAll("b[data-i]").forEach((x) => { x.onclick = () => { draftLegs.splice(+x.dataset.i, 1); renderDraft(); }; });
  }
  function closeModal() { $("modal").style.display = "none"; draftLegs = []; }
  function placeBet(m) {
    if (!draftLegs.length) { alert("Add at least one leg."); return; }
    const odds = parseFloat(($("oddsIn").value || "").replace(",", "."));
    const stake = parseFloat(($("stakeIn").value || "").replace(",", "."));
    if (!(odds > 1)) { alert("Enter the odds, e.g. 1.40"); return; }
    if (!(stake > 0)) { alert("Enter a stake."); return; }
    if (planFor) {
      const plans = loadPlans(), plan = plans[planFor], st = planState(planFor, plan);
      if (st.lost || st.pending) { alert("This plan can't take a bet right now."); return; }
      plan.bets.push({ leg: Math.max(0, ...plan.bets.map((x) => x.leg || 0)) + 1, date: new Date().toISOString().slice(0, 10), match: m.home + " vs " + m.away, kickoff: m.commence, selections: draftLegs.slice(), stake: st.bank, odds: odds, result: "pending", returnAmount: 0 });
      savePlans(plans);
      closeModal();
      planFor = null;
      renderPlans();
      renderResults();
      showView("plans");
      return;
    }
    const act = activeLocalAttempt();
    if (!act) { alert("Tap “New run” (top-left) first, then add the bet."); return; }
    const bets = act.att.bets || (act.att.bets = []);
    bets.push({
      leg: bets.length + 1,
      date: new Date().toISOString().slice(0, 10),
      match: m.home + " vs " + m.away,
      kickoff: m.commence,
      selections: draftLegs.slice(),
      stake: stake, odds: odds, result: "pending", returnAmount: 0,
    });
    saveLocal(act.all);
    closeModal();
    viewIdx = null; // jump back to your active attempt
    render(lastMatches);
    const line = m.home + " vs " + m.away + ": " + draftLegs.map((l) => l.label).join(" + ") + ", odds " + odds + ", " + cur + stake;
    alert("Saved on THIS phone only (not shared with friends yet).\n\nTo publish it to the group, send this line to your AI chat:\n\n" + line);
  }

  // ---- Refresh + "new version" notice (for people who added the page to their Home Screen) ----
  const reloadFresh = () => { location.href = location.pathname + "?r=" + Date.now(); };
  const myVersion = (Array.from(document.scripts || []).find((x) => /app\.js/.test(x.src || "")) || {}).src?.match(/v=(\d+)/)?.[1];
  async function checkVersion() {
    try {
      const html = await (await fetch("./index.html?c=" + Date.now(), { cache: "no-store" })).text();
      const latest = (html.match(/app\.js\?v=(\d+)/) || [])[1];
      if (latest && myVersion && latest !== myVersion) $("updateBar").hidden = false;
    } catch {}
  }
  $("refreshBtn").onclick = reloadFresh;
  $("updateNow").onclick = reloadFresh;
  if (document.addEventListener) document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });
  setInterval(checkVersion, 10 * 60 * 1000);
  checkVersion();

  // ---- Version label and backup / restore of everything kept on this phone ----
  $("ver").textContent = "version " + (myVersion || "?");
  $("bkCopy").onclick = async () => {
    const data = JSON.stringify({ app: "matchday", v: 1, savedAt: new Date().toISOString(), plans: localStorage.getItem(PLAN_KEY), runs: localStorage.getItem(LS_KEY), slips: localStorage.getItem("md_slips_v1") });
    $("bkText").value = data;
    try { await navigator.clipboard.writeText(data); alert("Copied. Paste it into Notes to keep it safe."); }
    catch { $("bkText").select(); alert("Press and hold the text, choose Copy, then paste it into Notes."); }
  };
  $("bkRestore").onclick = () => {
    let d;
    try { d = JSON.parse($("bkText").value.trim()); } catch { alert("That doesn't look like a Matchday backup. Paste the whole text."); return; }
    if (!d || d.app !== "matchday" || (d.plans == null && d.runs == null && d.slips == null)) { alert("That doesn't look like a Matchday backup."); return; }
    if (!confirm("Replace the bets on this phone with this backup (saved " + new Date(d.savedAt).toLocaleString() + ")?")) return;
    if (d.plans != null) localStorage.setItem(PLAN_KEY, d.plans);
    if (d.runs != null) localStorage.setItem(LS_KEY, d.runs);
    if (d.slips != null) localStorage.setItem("md_slips_v1", d.slips);
    location.reload();
  };

  // ---- Restart button ----
  function doRestart() {
    const raw = prompt("New run — starting bankroll (" + cur + ")?", "340");
    if (raw == null) return;
    const amt = parseFloat(String(raw).replace(/[^0-9.]/g, ""));
    if (!(amt > 0)) { alert("Please enter a number, e.g. 340"); return; }
    const all = getAttempts();
    const nextId = Math.max(0, ...all.map((a) => a.id || 0)) + 1;
    const local = loadLocal();
    local.push({ id: nextId, label: "Attempt " + nextId, startingBankroll: amt, status: "active", bets: [], created: new Date().toISOString() });
    saveLocal(local);
    viewIdx = null;
    render(lastMatches);
    alert("Started Attempt " + nextId + " with " + fmt(amt) + ".\n(Saved on this device. Tell me the amount and I'll add it to the shared site for your friends.)");
  }
  $("restartBtn").onclick = doRestart;

  // ---- boot + poll ----
  let aiChecks = null;   // what the AI web check found: ai-checks.json
  let teamNews = null;   // injuries and line-ups: team-news.json
  let analysis = null, analysisAt = 0;   // table, form and goals: analysis.json, read again only every 3 hours
  let pkgRun = null;   // the AI package run, kept by the Telegram job
  let trackRecord = null;   // how each kind of pick did, kept by the Telegram job
  async function loadLive() {
    try {
      const r = await fetch("./live.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return null;
      const j = await r.json();
      if (j.updatedAt) { feedUpdatedAt = j.updatedAt; const t = new Date(j.updatedAt); $("liveUpdated").textContent = "· updated " + t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
      try { const nr = await fetch("./team-news.json?t=" + Date.now(), { cache: "no-store" }); if (nr.ok) teamNews = await nr.json(); } catch {}
      try { const cr = await fetch("./ai-checks.json?t=" + Date.now(), { cache: "no-store" }); if (cr.ok) aiChecks = await cr.json(); } catch {}
      if (j.analysis) analysis = j.analysis;   // an older live.json still carried it
      if (!analysis || Date.now() - analysisAt > 3 * 3600000) { try { const ar = await fetch("./analysis.json?t=" + Math.floor(Date.now() / 3600000)); if (ar.ok) { analysis = await ar.json(); analysisAt = Date.now(); } } catch {} }
      try { const tr = await fetch("./telegram-state.json?t=" + Date.now(), { cache: "no-store" }); if (tr.ok) { const st = await tr.json(); trackRecord = st.record || null; pkgRun = st.packageRun || null; } } catch {}
      return j.matches || [];
    } catch { return null; }
  }
  async function loadAi() {
    try { const r = await fetch("./ai-track.json?t=" + Date.now(), { cache: "no-store" }); if (r.ok) aiTrack = await r.json(); } catch {}
    try { const r = await fetch("./ai2-track.json?t=" + Date.now(), { cache: "no-store" }); if (r.ok) aiTrack2 = await r.json(); } catch {}
    try { const r = await fetch("./ai3-track.json?t=" + Date.now(), { cache: "no-store" }); if (r.ok) aiTrack3 = await r.json(); } catch {}
    try { const r = await fetch("./picks.json?t=" + Date.now(), { cache: "no-store" }); if (r.ok) curated = await r.json(); } catch {}
    try { const r = await fetch("./odds.json?t=" + Date.now(), { cache: "no-store" }); if (r.ok) odds = await r.json(); } catch {}
  }
  let liveNow = [], feed = [];
  const seenLegs = {};
  const withLive = (m) => liveNow.concat(pastNow, kept, m).map((x) => (reports[x.id] && !x.facts ? Object.assign(x, { facts: reports[x.id] }) : x));
  // Final scores of your slips' games stay on the phone, so they are there as soon as the app opens and never vanish.
  const KEPT = "md_seen_v1";
  let kept = [], ready = false;
  try { kept = JSON.parse(localStorage.getItem(KEPT)) || []; } catch {}
  function keep(matches) {
    let slips = []; try { slips = JSON.parse(localStorage.getItem("md_slips_v1")) || []; } catch {}
    const done = matches.filter((m) => m.status === "FINISHED" && !m.guess);
    const have = new Map(kept.map((m) => [m.home + "|" + m.away + "|" + m.utcDate, m]));
    const before = have.size;
    slips.forEach((b) => (b.selections || []).forEach((s) => { const m = globalThis.Teams.findMatch(s.match, done, s.kickoff); if (m) have.set(m.home + "|" + m.away + "|" + m.utcDate, m); }));
    if (have.size !== before) { kept = [...have.values()].slice(-200); localStorage.setItem(KEPT, JSON.stringify(kept)); }
  }
  // Today's scores don't hold yesterday's games, so a scanned bet's earlier days are asked for as well.
  let pastNow = [];
  const pastDays = {};
  const dayId = (d) => d.toISOString().slice(0, 10).replace(/-/g, "");
  async function loadPast() {
    let slips = []; try { slips = JSON.parse(localStorage.getItem("md_slips_v1")) || []; } catch {}
    const open = slips.filter((b) => b.result !== "won" && b.result !== "lost");
    if (!open.length) return;
    const now = Date.now(), from = Math.max(now - 10 * 86400000, Math.min(...open.map((b) => b.leg)) - 3 * 86400000);
    for (let t = from; dayId(new Date(t)) < dayId(new Date(now)); t += 86400000) {
      const day = dayId(new Date(t));
      if (!pastDays[day] || pastDays[day].some((m) => m.status !== "FINISHED" && m.status !== "EXTRA")) { try { pastDays[day] = await globalThis.Live.read(null, day); } catch {} }
    }
    pastNow = Object.values(pastDays).flat();
    healKickoffs(slips);
    keep(withLive(feed));
  }
  // A kick-off misread from the slip would leave a played game "not started": take the real one from the result.
  const reports = {};   // match id -> what its report says
  async function loadReports(matches) {
    let slips = []; try { slips = JSON.parse(localStorage.getItem("md_slips_v1")) || []; } catch {}
    const X = globalThis.Extras; if (!X) return;
    for (const b of slips) for (const s of b.selections || []) {
      if (!X.TYPES.includes(s.type) || b.result === "won" || b.result === "lost") continue;
      const m = globalThis.Teams.findMatch(s.match, matches, s.kickoff);
      if (!m || !m.id || m.status === "TIMED" || (m.facts && m.status === "FINISHED")) continue;
      try {
        const r = await fetch("https://site.web.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=" + m.id, { cache: "no-store" });
        if (r.ok) reports[m.id] = X.facts(await r.json());
      } catch {}
      if (reports[m.id]) m.facts = reports[m.id];
    }
  }
  function healKickoffs(slips) {
    const T = globalThis.Teams, games = liveNow.concat(pastNow).filter((m) => m.status === "FINISHED");
    let changed = false;
    slips.forEach((b) => (b.selections || []).forEach((s) => {
      if (b.result === "won" || b.result === "lost" || !s.match || T.findMatch(s.match, games, s.kickoff)) return;
      const m = T.findMatch(s.match, games.filter((x) => new Date(x.utcDate).getTime() > b.leg - 3 * 86400000));
      if (m) { s.kickoff = m.utcDate; changed = true; }
    }));
    if (changed) localStorage.setItem("md_slips_v1", JSON.stringify(slips));
  }
  async function refresh() { await loadAi(); const m = await loadLive(); if (m) feed = m; keep(withLive(feed)); render(withLive(feed)); }

  // Every bet still open, from this phone: plan bets and scanned slips.
  function openBets() {
    let slips = []; try { slips = JSON.parse(localStorage.getItem("md_slips_v1")) || []; } catch {}
    const plans = loadPlans();
    const runs = [aiTrack, aiTrack2, aiTrack3].flatMap((t) => ((t && t.bets) || []).filter((b) => b.result === "pending"));
    return STAKES.flatMap((s) => plans[s].bets).concat(slips, runs).filter((b) => b.result !== "won" && b.result !== "lost");
  }
  // While a bet's game is on, read the scores often and say when something happens.
  async function liveTick() {
    if (document.hidden) return;
    const bets = openBets();
    if (!bets.length) return;
    try { liveNow = await globalThis.Live.read(); } catch { return; }
    await loadPast();
    await loadReports(withLive(feed));
    ready = true;
    keep(withLive(feed));
    const all = withLive(feed);
    for (const b of bets) betView(b, all).forEach((v, i) => {
      const id = betKey(b) + "|" + i, after = { score: v.score, state: v.cls }, what = globalThis.Live.news(seenLegs[id], after);
      seenLegs[id] = after;
      if (what) alertBet(what, v);
    });
    render(all);
  }
  function alertBet(what, v) {
    let box = document.getElementById("alerts");
    if (!box) { box = document.createElement("div"); box.id = "alerts"; document.body.appendChild(box); }
    const el = document.createElement("button");
    el.className = "alert " + (what === "won" ? "w" : what === "lost" ? "l" : "");
    el.innerHTML = `<b>${what === "goal" ? "⚽ Goal!" : what === "won" ? "✅ Your pick is in" : "⛔ Your pick is lost"} ${v.game} ${v.score}</b><span>${v.label} · ${v.chip}</span>`;
    el.onclick = () => el.remove();
    box.appendChild(el);
    if (navigator.vibrate) navigator.vibrate(200);
    setTimeout(() => el.remove(), 30000);
  }
  setupMenu();
  if (globalThis.Badges) globalThis.Badges.start(crestUrl);
  if (globalThis.Slips && $("scanBtn")) globalThis.Slips.start({ ready: () => ready, effectiveResult: (b, extra) => effectiveResult(b, lastMatches.concat(extra || [])), betView: (b, extra) => betView(b, lastMatches.concat(extra || [])), legRows, badge, events: () => (odds && odds.sports && odds.sports.football) || [], planBets, plans: planSummaries, hand: handPlan, reset: resetPlan, choose: choosePlan });
  const markLook = () => document.querySelectorAll("[data-look]").forEach((b) => b.classList.toggle("on", globalThis.MatchdayLook && b.dataset.look === globalThis.MatchdayLook.now()));
  document.querySelectorAll("[data-look]").forEach((b) => { b.onclick = () => { globalThis.MatchdayLook.choose(b.dataset.look); markLook(); }; });
  $("settingsBtn").onclick = () => { markLook(); showView("settings"); };
  renderNextUp();
  renderCalc();
  render([]);
  refresh().catch(() => {});
  setInterval(() => refresh().catch(() => {}), 60000);
  setInterval(updateCountdowns, 1000); // smooth kickoff countdowns
  if (globalThis.Live) { setInterval(liveTick, 40000); setTimeout(liveTick, 1500); document.addEventListener && document.addEventListener("visibilitychange", () => { if (!document.hidden) liveTick(); }); }
})();
