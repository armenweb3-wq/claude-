/*
 * Builds the analysis data from football-data.org: for every team in the five leagues, its place in the table,
 * its last five results and the goals in them. Pure functions (tested) plus one fetch that runs in the job.
 * Nothing here predicts anything: it only collects facts the page can show next to a price.
 */
import "../lib/teams.js";

const T = globalThis.Teams;
export const COMPETITIONS = ["PL", "CL", "PD", "BL1", "SA"];   // same five as the prices and scores

// standings: { PL: [tableRow...] }, finished: { PL: [match...] } as football-data.org sends them.
export function buildAnalysis({ standings, finished }, now = new Date()) {
  const teams = {}, byKey = {};
  // the Champions League first, so a club's own league (where the stakes are) overwrites it
  const order = [...COMPETITIONS].sort((a, b) => (a === "CL" ? -1 : b === "CL" ? 1 : 0));
  for (const code of order) {
    const table = standings[code] || [];
    const n = table.length;
    const games = (finished[code] || []).filter((m) => m.status === "FINISHED").sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
    table.forEach((row) => {
      const id = String(row.team.id), played = row.playedGames || 0;
      const mine = games.filter((m) => m.homeTeam.id === row.team.id || m.awayTeam.id === row.team.id).slice(-5);
      const form = [], last = { gf: 0, ga: 0, n: mine.length };
      mine.forEach((m) => {
        const home = m.homeTeam.id === row.team.id;
        const gf = (home ? m.score?.fullTime?.home : m.score?.fullTime?.away), ga = (home ? m.score?.fullTime?.away : m.score?.fullTime?.home);
        if (gf == null || ga == null) return;
        form.push(gf > ga ? "W" : gf === ga ? "D" : "L"); last.gf += gf; last.ga += ga;
      });
      const pts = (r) => r.points;
      const at = (pos) => (table[pos - 1] ? pts(table[pos - 1]) : null);
      const split = (home) => {
        const r = { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 };
        games.forEach((m) => {
          if ((home ? m.homeTeam.id : m.awayTeam.id) !== row.team.id) return;
          const gf = home ? m.score?.fullTime?.home : m.score?.fullTime?.away, ga = home ? m.score?.fullTime?.away : m.score?.fullTime?.home;
          if (gf == null || ga == null) return;
          r.p++; r.gf += gf; r.ga += ga; if (gf > ga) r.w++; else if (gf === ga) r.d++; else r.l++;
        });
        return r;
      };
      const all = games.filter((m) => m.homeTeam.id === row.team.id || m.awayTeam.id === row.team.id);
      const rec = {
        home: split(true), away: split(false), lastGame: all.length ? all[all.length - 1].utcDate : null,
        id, name: row.team.name, short: row.team.shortName, comp: code, domestic: code !== "CL",
        position: row.position, of: n, played, points: row.points, gd: row.goalDifference,
        toTop: at(1) != null ? at(1) - row.points : null,        // points behind the leaders
        toTop4: at(4) != null ? at(4) - row.points : null,       // points behind fourth place (a negative number means ahead)
        toSafety: at(n - 3) != null ? row.points - at(n - 3) : null,   // points above the last safe place
        form, formPts: form.reduce((a, r) => a + (r === "W" ? 3 : r === "D" ? 1 : 0), 0),
        gfpg: last.n ? +(last.gf / last.n).toFixed(2) : null, gapg: last.n ? +(last.ga / last.n).toFixed(2) : null,
      };
      if (teams[id] && rec.comp === "CL") return;
      teams[id] = rec;
      [row.team.name, row.team.shortName].forEach((nm) => { const k = T.key(nm); if (k) byKey[k] = id; });
    });
  }
  // meetings this season, newest last: key "smallerId-largerId" -> [[date, homeId, awayId, homeGoals, awayGoals]]
  const meetings = {};
  for (const code of COMPETITIONS) for (const m of finished[code] || []) {
    if (m.status !== "FINISHED" || m.score?.fullTime?.home == null) continue;
    const a = m.homeTeam.id, b = m.awayTeam.id, k = Math.min(a, b) + "-" + Math.max(a, b);
    (meetings[k] = meetings[k] || []).push([m.utcDate.slice(0, 10), a, b, m.score.fullTime.home, m.score.fullTime.away]);
  }
  for (const k of Object.keys(meetings)) meetings[k].sort((x, y) => x[0].localeCompare(y[0]));
  return { updatedAt: now.toISOString(), teams, byKey, meetings };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 10 requests, spaced out: the free plan allows 10 a minute.
export async function fetchAnalysis(token, fetchImpl = fetch, pauseMs = 7000) {
  const get = async (path) => {
    const res = await fetchImpl("https://api.football-data.org/v4" + path, { headers: { "X-Auth-Token": token } });
    if (!res.ok) throw new Error(`football-data ${path} answered ${res.status}`);
    return res.json();
  };
  const standings = {}, finished = {};
  for (const code of COMPETITIONS) {
    const s = await get(`/competitions/${code}/standings`);
    const total = (s.standings || []).filter((x) => x.type === "TOTAL").flatMap((x) => x.table || []);
    standings[code] = total;
    await sleep(pauseMs);
    const m = await get(`/competitions/${code}/matches?status=FINISHED`);
    finished[code] = m.matches || [];
    await sleep(pauseMs);
  }
  return buildAnalysis({ standings, finished });
}
