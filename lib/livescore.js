// Live scores for every league, read straight from ESPN's public scoreboard while the app is open.
(function (g) {
  const URL = "https://site.web.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=500";
  const safe = (s) => String(s == null ? "" : s).replace(/[<>&"`]/g, "").slice(0, 60);
  const logo = (u) => (/^https:\/\/a\.espncdn\.com\/[\w\/.\-]+\.png$/.test(u || "") ? u : "");

  // past: an earlier day is only for looking, so games that went to extra time are shown too
  function parse(data, past, all) {
    return ((data && data.events) || []).map((e) => {
      const c = (e.competitions || [])[0], st = e.status || {}, type = st.type || {};
      const side = (w) => c && (c.competitors || []).find((x) => x.homeAway === w);
      const h = side("home"), a = side("away");
      if (!h || !a) return null;
      if (/women|frauen|femen|femin/i.test((e.season || {}).slug || "")) return null;
      // only a plain full time settles a bet: bets count 90 minutes, so extra time and penalties are left alone
      const status = type.name === "STATUS_FULL_TIME" ? "FINISHED" : type.state === "in" ? (type.name === "STATUS_HALFTIME" ? "PAUSED" : "IN_PLAY") : past && type.state === "post" && /FINAL_(AET|PEN)/.test(type.name) ? "EXTRA" : all ? (type.state === "pre" ? "TIMED" : type.state === "post" ? "OFF" : null) : null;
      if (!status) return null;
      // goals in order, each with the score it made
      const tally = [0, 0];
      const goals = (c.details || []).filter((d) => d.scoringPlay && !d.shootout).map((d) => {
        const home = String((d.team || {}).id) === String(h.team.id || h.id); tally[home ? 0 : 1]++;
        const who = ((d.athletesInvolved || [])[0] || {}).shortName;
        return { at: safe((d.clock || {}).displayValue), score: tally.join("-"), who: safe(who) + (d.ownGoal ? " (own goal)" : d.penaltyKick ? " (pen)" : "") };
      });
      if (g.Badges) { g.Badges.add(h.team.displayName, logo(h.team.logo)); g.Badges.add(a.team.displayName, logo(a.team.logo)); }
      return { id: /^\d+$/.test(e.id) ? e.id : "", goals, home: safe(h.team.displayName), away: safe(a.team.displayName), homeLogo: logo(h.team.logo), awayLogo: logo(a.team.logo),
        status, homeScore: Number(h.score), awayScore: Number(a.score), utcDate: e.date,
        minute: type.name === "STATUS_HALFTIME" ? "HT" : safe(st.displayClock) };
    }).filter(Boolean);
  }

  // day: "20260709" for the games of an earlier date
  async function read(fetcher, day, all) {
    const r = await (fetcher || fetch)(day ? URL.replace("500", "900") + "&dates=" + day : URL, { cache: "no-store" });
    if (!r.ok) throw new Error("scores " + r.status);
    return parse(await r.json(), !!day, all);
  }

  // What changed for one bet leg since the last look. before/after: {score, state}
  function news(before, after) {
    if (!before) return null;
    if (after.state !== before.state && (after.state === "hit" || after.state === "miss")) return after.state === "hit" ? "won" : "lost";
    if (after.score && before.score && after.score !== before.score) return "goal";
    return null;
  }
  g.Live = { parse, read, news };
})(globalThis);
