/*
 * Which bets to suggest, and how to build a package (several games in one bet).
 * Pure functions on odds.json events; used by the app (script tag) and by the Telegram sender (node).
 * Prices only: it knows nothing about injuries, line-ups or form.
 */
(function (g) {
  const BANDS = { 1.2: [1.15, 1.29], 1.4: [1.33, 1.49] };
  const price = (v) => (v && typeof v === "object") ? +v.price : +v;
  const gameKey = (e) => `${e.home}|${e.away}|${e.commence}`;
  const matchName = (e) => `${e.home} vs ${e.away}`;

  // Every single bet on these events whose price falls in the band, earliest kick-off first.
  function betsInBand(events, band) {
    const [lo, hi] = BANDS[band] || BANDS[1.2];
    const out = [];
    (events || []).forEach((e) => {
      const add = (v, label, extra) => {
        const p = price(v);
        if (p >= lo && p <= hi) out.push({ e, price: p, sel: { label, ...extra, match: matchName(e), kickoff: e.commence } });
      };
      Object.entries(e.best || {}).forEach(([team, v]) => team === "Draw" ? add(v, "Draw", { type: "draw" }) : add(v, team + " to win", { type: "team_win", team }));
      Object.entries(e.totals || {}).forEach(([line, t]) => {
        if (t.over) add(t.over, `Over ${line} goals`, { type: "over_goals", line: +line });
        if (t.under) add(t.under, `Under ${line} goals`, { type: "under_goals", line: +line });
      });
    });
    return out.sort((x, y) => new Date(x.e.commence) - new Date(y.e.commence) || x.price - y.price);
  }

  // A package: one bet per game (never two on the same game), earliest games first.
  function buildPackage(cands, size) {
    const seen = new Set(), legs = [];
    for (const c of cands) {
      const k = gameKey(c.e);
      if (seen.has(k)) continue;
      seen.add(k); legs.push(c);
      if (legs.length >= (size || 3)) break;
    }
    return legs.length >= 2 ? legs : null;
  }

  const combined = (legs) => Math.round(legs.reduce((a, l) => a * l.price, 1) * 100) / 100;
  // What the combined price implies as a chance (all legs must win), in whole percent.
  const chance = (legs) => Math.round(legs.reduce((a, l) => a * (1 / l.price), 1) * 100);

  g.Picks = { BANDS, betsInBand, buildPackage, combined, chance, gameKey, matchName };
})(globalThis);
