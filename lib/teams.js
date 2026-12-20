/*
 * Team-name matching, shared by the page (app.js) and the bots (engine.mjs).
 * Prices come from The Odds API and results from football-data.org, which spell many
 * clubs differently ("Inter Milan" / "FC Internazionale Milano"). Names must be EQUAL
 * after tidying: a name we don't recognise leaves a bet pending, never settles it wrongly.
 */
(function (g) {
  const NOISE = new Set("fc cf afc ac as ss ssc acf us cfc bc sc sv rc rcd ud ca tsg vfl vfb fsv cp fk sk club clube calcio de futbol balompie and 1 04 05 1846 1899 1907 1909 1910 1913".split(" "));
  const ALIAS = {
    "athletic bilbao": "athletic", "atleti": "atletico madrid", "deportivo alaves": "alaves",
    "real oviedo": "oviedo", "espanyol barcelona": "espanyol", "rayo vallecano madrid": "rayo vallecano",
    "bayern": "bayern munich", "bayern munchen": "bayern munich", "cologne": "koln",
    "inter": "inter milan", "internazionale": "inter milan", "internazionale milano": "inter milan", "hellas verona": "verona",
    "man united": "manchester united", "man city": "manchester city", "man utd": "manchester united",
    "hull": "hull city", "leeds": "leeds united", "newcastle": "newcastle united", "west ham": "west ham united", "spurs": "tottenham hotspur", "tottenham": "tottenham hotspur",
    "brighton": "brighton hove albion", "ipswich": "ipswich town", "coventry": "coventry city", "leicester": "leicester city", "norwich": "norwich city", "wolverhampton": "wolverhampton wanderers",
    "psg": "paris saint germain", "paris sg": "paris saint germain",
    "sporting lisbon": "sporting portugal", "sport lisboa e benfica": "benfica", "sl benfica": "benfica",
    "olympiacos": "olympiakos", "pae olympiakos sfp": "olympiakos", "copenhagen": "kobenhavn",
  };
  // "AC Milan" must not collapse into anything shared with Inter: it becomes plain "milan".
  const key = (name) => {
    const k = (name || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ø/g, "o")
      .replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => !NOISE.has(w)).join(" ");
    return ALIAS[k] || k;
  };
  // Is `name` the home or away side of match m? (m carries short and full names.)
  const isSide = (m, s, name) => {
    const k = key(name);
    return !!k && [m[s], m[s + "Full"]].some((n) => n && key(n) === k);
  };
  const side = (m, name) => (isSide(m, "home", name) ? "home" : isSide(m, "away", name) ? "away" : null);
  // "Home vs Away" -> the match, preferring the one at the bet's kick-off time.
  function findMatch(betName, matches, kickoff) {
    const parts = (betName || "").split(/\s+vs\.?\s+|\s+-\s+/i).filter(Boolean);
    if (parts.length < 2) return null;
    const near = kickoff ? new Date(kickoff).getTime() : NaN;
    return (matches || []).find((m) => {
      if (!isNaN(near) && m.utcDate && Math.abs(new Date(m.utcDate).getTime() - near) > 36 * 3600000) return false;
      const a = side(m, parts[0]), b = side(m, parts[1]);
      return a && b && a !== b;
    }) || null;
  }
  g.Teams = { key, side, findMatch };
})(globalThis);
