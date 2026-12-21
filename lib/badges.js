// Team badges, in one place: remembered from the score feed, then put beside every team name on screen.
(function (g) {
  const STORE = "md_badges_v1";
  let map = {};
  try { map = JSON.parse(localStorage.getItem(STORE)) || {}; } catch {}
  let timer = null, fallback = () => "";
  const save = () => { clearTimeout(timer); timer = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(map)); } catch {} }, 500); };
  function add(name, url) {
    const k = g.Teams && g.Teams.key(name);
    if (k && url && map[k] !== url) { map[k] = url; save(); }
  }
  const known = (name) => map[g.Teams.key(name)] || "";
  const get = (name) => map[g.Teams.key(name)] || fallback(name) || "";
  // The pieces of a line that can be a team name: "A v B", "A, B", "Live 63': A 1 – 0 B".
  const SPLIT = /( vs? |, |: |\s*\d+\s*–\s*\d+\s*|⭐ )/;
  const PLACES = ".mb-teams>b, .mb-mid>b, .d-row>span:nth-child(2), .d-top>span:first-child, .d-sub, .m-score>span, .m-teams b, .box-score, .live-score-pill, .g-teams, .match .teams, .bet-match, .card.hero .h, #active .h, .modal-title, .mb-pop h3, .pend-head>b";

  function decorate(root) {
    root.querySelectorAll(PLACES).forEach((el) => {
      const walk = g.document.createTreeWalker(el, 4), texts = [];
      for (let n = walk.nextNode(); n; n = walk.nextNode()) texts.push(n);
      texts.forEach((node) => {
        if (node.mdDone) return;
        const parts = node.nodeValue.split(SPLIT), urls = parts.map((p, i) => (i % 2 || !p.trim() ? "" : get(p.trim())));
        if (!urls.some(Boolean)) return;
        const out = g.document.createDocumentFragment();
        parts.forEach((p, i) => {
          if (urls[i]) { const img = g.document.createElement("img"); img.className = "crest tb"; img.alt = ""; img.src = urls[i]; img.onerror = () => img.remove(); out.appendChild(img); }
          const t = g.document.createTextNode(p); t.mdDone = true; out.appendChild(t);
        });
        node.replaceWith(out);
      });
    });
  }

  // Fill the list from a week back to a week ahead, at most twice a day.
  async function fill() {
    const AT = "md_badges_at";
    if (Date.now() - Number(localStorage.getItem(AT) || 0) < 12 * 3600000) return;
    const days = Array.from({ length: 15 }, (_, i) => new Date(Date.now() + (i - 7) * 86400000).toISOString().slice(0, 10).replace(/-/g, ""));
    const got = await Promise.all(days.map((d) => g.Live.read(null, d, true).then(() => true, () => false)));
    if (got.some(Boolean)) localStorage.setItem(AT, String(Date.now()));
    decorate(g.document.body);
  }

  function start(more) {
    fallback = more || fallback;
    let queued = false;
    const run = () => { queued = false; decorate(g.document.body); };
    new MutationObserver(() => { if (!queued) { queued = true; setTimeout(run, 0); } }).observe(g.document.body, { childList: true, subtree: true });
    run(); fill().catch(() => {});
  }
  g.Badges = { add, get, known, start };
})(globalThis);
