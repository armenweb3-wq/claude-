// One-off check of the API-Football key: does it give THIS season's injuries and line-ups for our leagues?
// The repository is public and so are its job logs: never print the key or anything about the account holder.
const KEY = process.env.API_FOOTBALL_KEY;
const SEASON = 2026;
const LEAGUES = { "Premier League": 39, "La Liga": 140, "Bundesliga": 78, "Serie A": 135, "Champions League": 2 };
const get = async (path) => {
  const r = await fetch("https://v3.football.api-sports.io" + path, { headers: { "x-apisports-key": KEY } });
  const j = await r.json();
  const err = j.errors && Object.keys(j.errors).length ? JSON.stringify(j.errors) : "";
  if (!r.ok || err) throw new Error(`${path}: ${r.status} ${err}`);
  return j.response;
};
if (!KEY) { console.log("No API_FOOTBALL_KEY. Nothing checked."); process.exit(0); }
try {
  const s = await get("/status");
  console.log(`Plan: ${s.subscription.plan}, active: ${s.subscription.active}, requests today: ${s.requests.current} of ${s.requests.limit_day}`);
  for (const [name, id] of Object.entries(LEAGUES)) {
    const next = await get(`/fixtures?league=${id}&season=${SEASON}&next=3`);
    if (!next.length) { console.log(`${name}: no coming games found`); continue; }
    const f = next[0];
    const out = await get(`/injuries?fixture=${f.fixture.id}`);
    console.log(`\n${name}: ${f.teams.home.name} v ${f.teams.away.name}, ${f.fixture.date}: ${out.length} players listed as missing or doubtful`);
    out.slice(0, 20).forEach((x) => console.log(`  ${x.team.name}: ${x.player.name} (${x.player.type}, ${x.player.reason})`));
    const last = await get(`/fixtures?league=${id}&season=${SEASON}&last=1`);
    if (last.length) console.log(`  line-ups of the last played game: ${(await get(`/fixtures/lineups?fixture=${last[0].fixture.id}`)).length} teams`);
  }
} catch (e) { console.log("::error title=API-Football check::" + e.message); }
