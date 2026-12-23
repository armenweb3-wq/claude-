// "Are we winning?": money in, money back and the difference, only from bets that are decided.
(function (g) {
  const eur = (n) => "€" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const signed = (n) => (n > 0.004 ? "+" : n < -0.004 ? "−" : "") + eur(n);

  // list: [{stake, odds, result}]. need: the share of wins that would only get the money back, at these odds.
  function sum(list) {
    const done = list.filter((b) => (b.result === "won" || b.result === "lost") && Number(b.stake) > 0 && Number(b.odds) > 1);
    const won = done.filter((b) => b.result === "won");
    const inn = done.reduce((a, b) => a + Number(b.stake), 0), back = won.reduce((a, b) => a + b.stake * b.odds, 0);
    return { n: done.length, won: won.length, lost: done.length - won.length, waiting: list.filter((b) => !b.result || b.result === "pending").length,
      in: inn, back, net: back - inn, rate: done.length ? Math.round(won.length * 100 / done.length) : 0,
      need: done.length ? Math.round(done.reduce((a, b) => a + 1 / b.odds, 0) * 100 / done.length) : 0 };
  }

  function card(title, s, note) {
    if (!s.n) return `<div class="d-card"><div class="d-top"><span>${title}</span></div><div class="d-sub">Nothing decided yet${s.waiting ? ` · ${s.waiting} waiting` : ""}.</div></div>`;
    return `<div class="d-card ${s.net > 0.004 ? "won" : s.net < -0.004 ? "lost" : ""}"><div class="d-top"><span>${title}</span><span class="w-net ${s.net < 0 ? "down" : "up"}">${signed(s.net)}</span></div>
      <div class="d-sub">Put in ${eur(s.in)} · got back ${eur(s.back)}</div>
      <div class="d-sub">${s.won} won · ${s.lost} lost${s.waiting ? ` · ${s.waiting} waiting` : ""}</div>
      <div class="d-sub">Winning <b>${s.rate}%</b> · need <b>${s.need}%</b> just to break even</div>${note ? `<div class="d-sub">${note}</div>` : ""}</div>`;
  }

  const TEN = 10;
  function picks(state) {
    return Object.values((state || {}).signals || {}).map((s) => ({ stake: TEN, odds: s.odds, result: s.result, kind: s.kind === "package" ? "Several games together" : { good: "Good", ok: "OK", risky: "Risky" }[s.level] || "No tag" }));
  }
  const runBets = (t) => ((t && t.history) || []).flatMap((r) => r.bets || []).concat((t && t.bets) || []);

  // A run re-bets its winnings, so adding up the stakes would count the same money again. Only the start is put in.
  function run(t) {
    const start = Number(t && t.startingBankroll) || 500, old = (t && t.history) || [], now = (t && t.bets) || [];
    let bank = start, lost = old.length;
    for (const b of now) { if (b.result === "won") bank = b.returnAmount; else if (b.result === "lost") { bank = 0; lost++; } }
    const runs = old.length + (now.length || !old.length ? 1 : 0);
    return { runs, lost, start, bank, in: runs * start, net: sum(runBets(t)).net };
  }
  function runCard(title, t) {
    if (!t) return "";
    if (/flat|level/i.test(t.mode || "") || t.stakePct) return card(title, sum(runBets(t)));
    const r = run(t);
    return `<div class="d-card ${r.net > 0.004 ? "won" : r.net < -0.004 ? "lost" : ""}"><div class="d-top"><span>${title}</span><span class="w-net ${r.net < 0 ? "down" : "up"}">${signed(r.net)}</span></div>
      <div class="d-sub">${r.runs} runs started with ${eur(r.start)} each · ${r.lost} lost</div>
      <div class="d-sub">Current run holds ${eur(r.bank)}</div></div>`;
  }

  // items: [{verdict: good|doubt|bad, state: hit|miss}]. How often each kind of verdict was right.
  function verdicts(items) {
    const kinds = [["good", "Looks good"], ["doubt", "A doubt"], ["bad", "Looks bad"]].map(([k, name]) => {
      const l = items.filter((x) => x.verdict === k), hit = l.filter((x) => x.state === "hit").length;
      return { k, name, n: l.length, hit, rate: l.length ? Math.round(hit * 100 / l.length) : 0 };
    });
    const html = items.length
      ? `<div class="d-card"><div class="d-top"><span>How the AI's verdicts did</span></div>${kinds.map((x) => `<div class="d-sub">${x.name}: ${x.n ? `your pick won <b>${x.rate}%</b> (${x.hit} of ${x.n})` : "none yet"}</div>`).join("")}
        <div class="d-sub">${items.length < 30 ? `Only ${items.length} games so far. Too few to trust yet.` : "A good AI check: 'Looks good' wins clearly more often than 'Looks bad'."}</div></div>`
      : `<div class="d-card"><div class="d-top"><span>How the AI's verdicts did</span></div><div class="d-sub">Nothing to show yet. Tap Analyse on a slip before its games, then come back after they finish.</div></div>`;
    return { kinds, html };
  }

  function view(state, tracks, mine, judged) {
    const p = picks(state), kinds = ["Good", "OK", "Risky", "No tag", "Several games together"].filter((k) => p.some((b) => b.kind === k));
    const total = sum(p);
    return `<h2>Your scanned bets</h2>${card("Your money", sum(mine))}
      <div id="learnBox"></div>
      <h2>Does the AI check work?</h2>${verdicts(judged || []).html}
      <h2>Telegram picks · if €${TEN} on each</h2>${card("All picks", total)}
      ${kinds.map((k) => card(k, sum(p.filter((b) => b.kind === k)))).join("")}
      ${total.n < 30 ? `<p class="fine">Only ${total.n} picks decided. That is too few to say which kind is really best.</p>` : ""}
      <h2>AI runs · practice money</h2>${tracks.map(([name, t]) => runCard(name, t)).join("")}`;
  }

  async function load() {
    const el = g.document.getElementById("money");
    const get = async (f) => { try { const r = await fetch("./" + f + "?t=" + Date.now(), { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; } };
    const [st, a, b, c] = await Promise.all(["telegram-state.json", "ai-track.json", "ai2-track.json", "ai3-track.json"].map(get));
    if (!st && !a) { if (!el.innerHTML) el.innerHTML = `<p class="fine">Couldn't load. Tap Money again.</p>`; return; }
    el.innerHTML = view(st, [["AI run", a], ["AI run 2.0", b], ["Pro", c]], g.Slips && g.Slips.all ? g.Slips.all() : [], g.Slips && g.Slips.verdictItems ? g.Slips.verdictItems() : []);
    if (g.Learn && g.Learn.load) g.Learn.load();
  }
  if (g.document) g.document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest('[data-view="money"]')) load(); });
  g.Money = { sum, run, view, verdicts };
})(globalThis);
