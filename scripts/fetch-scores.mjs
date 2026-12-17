/*
 * Fetches scores for five football competitions from football-data.org (free tier)
 * and writes them to live.json. Runs in GitHub Actions on a schedule — NOT in the browser.
 *
 * Requires env var FOOTBALL_DATA_TOKEN (a free API key from football-data.org),
 * stored as a GitHub repo secret.
 */
import { writeFileSync, readFileSync } from "node:fs";
import { fetchAnalysis } from "./analysis-core.mjs";

const TOKEN = process.env.FOOTBALL_DATA_TOKEN;
if (!TOKEN) {
  console.error("Missing FOOTBALL_DATA_TOKEN env var.");
  process.exit(1);
}

// Window: the last week plus the next two days (the API allows 10 days in one request).
const day = (offset) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
// Premier League, Champions League, La Liga, Bundesliga, Serie A: same five as the odds.
const url = `https://api.football-data.org/v4/matches?competitions=PL,CL,PD,BL1,SA&dateFrom=${day(-7)}&dateTo=${day(3)}`;

async function main() {
  const res = await fetch(url, { headers: { "X-Auth-Token": TOKEN } });
  if (!res.ok) {
    console.error(`API error ${res.status}: ${await res.text()}`);
    process.exit(1);
  }
  const data = await res.json();

  const matches = (data.matches || []).map((m) => ({
    home: m.homeTeam?.shortName || m.homeTeam?.name || "TBD",
    away: m.awayTeam?.shortName || m.awayTeam?.name || "TBD",
    homeFull: m.homeTeam?.name || "",
    awayFull: m.awayTeam?.name || "",
    competition: m.competition?.name || "",
    status: m.status, // SCHEDULED | TIMED | IN_PLAY | PAUSED | FINISHED
    homeScore: m.score?.regularTime?.home ?? m.score?.fullTime?.home ?? null, // 90 minutes, as bookmakers settle
    awayScore: m.score?.regularTime?.away ?? m.score?.fullTime?.away ?? null,
    utcDate: m.utcDate,
  }));

  // Table, form and goals for every team: its own file (analysis.json, ~180 KB), refreshed twice a day, so the
  // scores file the phone reads every minute stays small. An older live.json that still carries it is read once.
  let analysis = null;
  try { analysis = JSON.parse(readFileSync("analysis.json", "utf8")); } catch {}
  if (!analysis) { try { analysis = JSON.parse(readFileSync("live.json", "utf8")).analysis || null; } catch {} }
  if (!analysis || Date.now() - new Date(analysis.updatedAt) > 12 * 3600000) {
    try { analysis = await fetchAnalysis(TOKEN); console.log("Analysis refreshed."); }
    catch (e) { console.error("Analysis not refreshed:", e.message); }   // keep the old one; the scores still go out
  }
  if (analysis) writeFileSync("analysis.json", JSON.stringify(analysis) + "\n");
  const out = { updatedAt: new Date().toISOString(), matches };
  const json = JSON.stringify(out, null, 2);

  // Only report a change if content actually differs (lets the workflow skip empty commits).
  let prev = "";
  try { prev = readFileSync("live.json", "utf8"); } catch {}
  const prevMatches = prev ? JSON.stringify(JSON.parse(prev).matches) : "";
  if (prevMatches === JSON.stringify(matches)) {
    console.log("No score changes.");
    writeFileSync("live.json", json); // still refresh updatedAt locally; workflow checks git diff
    process.exit(0);
  }

  writeFileSync("live.json", json);
  console.log(`Wrote ${matches.length} matches to live.json`);
}

main().catch((e) => { console.error(e); process.exit(1); });
