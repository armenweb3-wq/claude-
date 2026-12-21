/*
 * Injuries, suspensions, line-ups and "a bigger game is coming", from API-Football, into team-news.json.
 * Only games of the next 60 hours. Squads (who the key players are) are kept and re-read every 3 days.
 * The repository and its logs are public: never print the key or anything about the account.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import "../lib/extras.js";

export const SEASON = 2026;
const LEAGUES = [39, 140, 78, 135, 2];   // England, Spain, Germany, Italy, Champions League
const EUROPE = { 2: "Champions League", 3: "Europa League", 848: "Conference League" };
const HOUR = 3600000, DAY = 24 * HOUR;

// A regular starter (60% of the most-used player's starts) or one of the three top scorers (3+ goals).
export function keyPlayers(rows) {
  const list = rows.map((r) => ({
    id: r.player.id,
    starts: r.statistics.reduce((a, s) => a + (s.games.lineups || 0), 0),
    goals: r.statistics.reduce((a, s) => a + (s.goals.total || 0), 0),
    name: r.player.name,
  }));
  const most = Math.max(0, ...list.map((p) => p.starts));
  const scorers = list.filter((p) => p.goals >= 3).sort((a, b) => b.goals - a.goals).slice(0, 3);
  return list.filter((p) => (most >= 3 && p.starts >= most * 0.6) || scorers.includes(p)).map((p) => ({ id: p.id, name: p.name }));
}

const whyOf = (reason) => /red|yellow|suspen/i.test(reason || "") ? "suspended" : "injured";
export function missingList(injuries, teamId, keys) {
  const seen = new Set();
  return injuries.filter((x) => x.team.id === teamId && !seen.has(x.player.id) && seen.add(x.player.id))
    .map((x) => ({ id: x.player.id, name: x.player.name, why: /ill/i.test(x.player.reason || "") ? "ill" : whyOf(x.player.reason), doubt: x.player.type !== "Missing Fixture", key: keys.some((k) => k.id === x.player.id) }));
}
// Key players who are fit enough to be missing from no list, and still not starting.
export function restedList(lineup, keys, out) {
  if (!lineup || !(lineup.startXI || []).length) return [];
  const starting = new Set(lineup.startXI.map((p) => p.player.id));
  return keys.filter((k) => !starting.has(k.id) && !out.some((o) => o.id === k.id && !o.doubt)).map((k) => ({ id: k.id, name: k.name, why: "not starting" }));
}

export async function buildNews({ get, now, old }) {
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const squads = { ...((old && old.squads) || {}) };
  async function squad(id) {
    const have = squads[id];
    if (have && have.roster && now - new Date(have.at) < DAY) return have;
    const rows = [];
    for (let page = 1; page <= 4; page++) {
      const r = await get(`/players?team=${id}&season=${SEASON}&page=${page}`);
      rows.push(...r.response);
      if (!r.paging || page >= r.paging.total) break;
    }
    const next = (await get(`/fixtures?team=${id}&next=4`)).response.map((f) => ({ at: f.fixture.date, league: f.league.id }));
    const prev = (await get(`/fixtures?team=${id}&last=1`)).response[0];
    const lu = prev ? (await get(`/fixtures/lineups?fixture=${prev.fixture.id}&team=${id}`)).response[0] : null;
    return (squads[id] = { at: now.toISOString(), key: keyPlayers(rows), roster: rosterOf(rows), last: lu ? { formation: lu.formation, players: xiOf(lu) } : null, next });
  }
  const games = [];
  for (const league of LEAGUES) {
    const fixtures = (await get(`/fixtures?league=${league}&season=${SEASON}&from=${day(now)}&to=${day(now.getTime() + 3 * DAY)}`)).response;
    for (const f of fixtures) {
      const kickoff = new Date(f.fixture.date);
      if (kickoff <= now || kickoff - now > 60 * HOUR) continue;
      const injuries = (await get(`/injuries?fixture=${f.fixture.id}`)).response;
      const lineups = kickoff - now <= 75 * 60000 ? (await get(`/fixtures/lineups?fixture=${f.fixture.id}`)).response : [];
      const side = async (team) => {
        const s = await squad(team.id), out = missingList(injuries, team.id, s.key);
        const lineup = lineups.find((l) => l.team.id === team.id), rested = restedList(lineup, s.key, out);
        const eleven = elevenOf(lineup, s.last, s.roster, out);
        const big = s.next.find((n) => EUROPE[n.league] && new Date(n.at) - kickoff > HOUR && new Date(n.at) - kickoff <= 4 * DAY);
        return { id: team.id, name: team.name, out, rested, eleven, ...(big ? { bigGame: `${EUROPE[big.league]} game ${Math.max(1, Math.round((new Date(big.at) - kickoff) / DAY))} days later` } : {}) };
      };
      let more = [];   // corners, cards, scorers: only for games of the next day and a half, one request each
      if (kickoff - now <= 36 * HOUR) { try { more = globalThis.Extras.prices((await get(`/odds?fixture=${f.fixture.id}`)).response); } catch (e) { console.log("Extra prices not read: " + e.message); } }
      games.push({ id: f.fixture.id, kickoff: f.fixture.date, lineups: lineups.length > 0, more, home: await side(f.teams.home), away: await side(f.teams.away) });
    }
  }
  for (const [id, s] of Object.entries(squads)) if (now - new Date(s.at) > 10 * DAY) delete squads[id];
  return { updatedAt: now.toISOString(), games, squads };
}

// Everyone who has started this season: what the app needs to draw a team and to say who matters.
export function rosterOf(rows) {
  return rows.map((r) => ({ id: r.player.id, name: r.player.name,
    starts: r.statistics.reduce((a, s) => a + (s.games.lineups || 0), 0),
    goals: r.statistics.reduce((a, s) => a + (s.goals.total || 0), 0),
    pos: ((r.statistics.find((s) => s.games.position) || { games: {} }).games.position || "Midfielder")[0].replace("A", "F") }))
    .filter((p) => p.starts > 0).sort((a, b) => b.starts - a.starts).slice(0, 30);
}
const xiOf = (lineup) => ((lineup && lineup.startXI) || []).map((p) => ({ id: p.player.id, name: p.player.name, pos: p.player.pos, grid: p.player.grid }));

// The eleven to draw: the official one once it is out; before that, the last one with anybody missing
// replaced by the fit player of the same position who has started most.
export function elevenOf(lineup, last, roster, out) {
  const info = (p) => { const r = roster.find((x) => x.id === p.id); return { ...p, starts: r ? r.starts : 0, goals: r ? r.goals : 0 }; };
  if (xiOf(lineup).length) return { confirmed: true, formation: lineup.formation, players: xiOf(lineup).map(info) };
  if (!last || !last.players.length) return null;
  const gone = new Set(out.filter((o) => !o.doubt).map((o) => o.id)), used = new Set(last.players.map((p) => p.id));
  const players = last.players.map((p) => {
    if (!gone.has(p.id)) return info(p);
    const sub = roster.find((r) => r.pos === p.pos && !used.has(r.id) && !gone.has(r.id));
    if (!sub) return null;
    used.add(sub.id);
    return info({ id: sub.id, name: sub.name, pos: p.pos, grid: p.grid });
  }).filter(Boolean);
  return { confirmed: false, formation: last.formation, players };
}

// Read again when it is two hours old, or a game without line-ups starts within 75 minutes.
export const due = (old, now) => !old || old.games.some((g) => g.home.id === undefined || g.more === undefined) || now - new Date(old.updatedAt) > 2 * HOUR
  || old.games.some((g) => !g.lineups && new Date(g.kickoff) > now && new Date(g.kickoff) - now <= 75 * 60000);

async function main() {
  const KEY = process.env.API_FOOTBALL_KEY;
  if (!KEY) { console.log("No API_FOOTBALL_KEY. Team news not read."); return; }
  let old = null;
  try { old = JSON.parse(readFileSync("team-news.json", "utf8")); } catch {}
  try { old.squads = JSON.parse(readFileSync("squads.json", "utf8")); } catch {}
  const now = new Date();
  if (!due(old, now)) { console.log("Team news is fresh."); return; }
  let calls = 0;
  const get = async (path) => {
    if (++calls % 8 === 0) await new Promise((r) => setTimeout(r, 2000));   // stay well under the per-minute limit
    const r = await fetch("https://v3.football.api-sports.io" + path, { headers: { "x-apisports-key": KEY } });
    const j = await r.json();
    if (!r.ok || (j.errors && Object.keys(j.errors).length)) throw new Error(`${path}: ${r.status} ${JSON.stringify(j.errors || {})}`);
    return j;
  };
  try {
    const news = await buildNews({ get, now, old });
    const { squads, ...forApp } = news;   // the squads are the job's own cache; the phone only needs the games
    writeFileSync("squads.json", JSON.stringify(squads) + "\n");
    writeFileSync("team-news.json", JSON.stringify(forApp) + "\n");
    console.log(`Team news: ${news.games.length} games, ${calls} requests.`);
    for (const x of news.games) console.log(`Extra prices: ${(x.more || []).map((m) => m.title).join(", ") || "none"}`);
  } catch (e) { console.log("::error title=Team news not read::" + e.message); }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
