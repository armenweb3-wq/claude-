/*
 * Multi-sport odds fetcher — The Odds API (the-odds-api.com).
 * Runs in GitHub Actions; key is the secret ODDS_API_KEY (never committed).
 * Writes upcoming events + best decimal H2H odds per sport to odds.json.
 *
 * QUOTA: free tier = 500 requests/month. Each sport key = 1 request per run.
 * Keep the schedule conservative (see odds.yml).
 */
import { readFileSync, writeFileSync } from "node:fs";

// The workflow wakes every 6 hours; we only spend quota once the saved prices are this old.
const MIN_AGE_HOURS = 20;

const KEY = process.env.ODDS_API_KEY;
if (!KEY) { console.error("Missing ODDS_API_KEY"); process.exit(1); }

// category -> list of The Odds API sport keys (out-of-season keys just return nothing)
// Five football competitions. Cost: h2h+totals in one region = 2 requests per key,
// so 10 a day = about 310 a month of the free 500. Keep it to once a day.
const SPORTS = {
  football: [
    "soccer_epl",
    "soccer_uefa_champs_league",
    "soccer_spain_la_liga",
    "soccer_germany_bundesliga",
    "soccer_italy_serie_a",
  ],
  tennis: [
    // "tennis_atp_wimbledon", "tennis_wta_wimbledon", "tennis_atp_us_open", "tennis_wta_us_open",
  ],
  basketball: [/* "basketball_nba" */],
  nfl: [/* "americanfootball_nfl" */],
  mma: [/* "mma_mixed_martial_arts" */],
};

async function fetchSport(sportKey) {
  const url = `https://api.the-odds-api.com/v4/sports/${sportKey}/odds/?apiKey=${KEY}&regions=eu&markets=h2h,totals&oddsFormat=decimal`;
  const res = await fetch(url);
  const remaining = res.headers.get("x-requests-remaining");
  if (!res.ok) { console.error(`${sportKey}: HTTP ${res.status}`); return { events: [], remaining, failed: true }; }
  const data = await res.json();
  const events = (data || []).map((ev) => {
    const best = {};      // h2h: outcome -> {price, book}
    const totals = {};    // goal line -> { over:{price,book}, under:{price,book} }  (best prices)
    for (const bk of ev.bookmakers || []) {
      for (const mkt of bk.markets || []) {
        if (mkt.key === "h2h") {
          for (const o of mkt.outcomes || []) {
            if (!best[o.name] || o.price > best[o.name].price) best[o.name] = { price: o.price, book: bk.title };
          }
        } else if (mkt.key === "totals") {
          for (const o of mkt.outcomes || []) {
            const L = String(o.point);
            const k = (o.name || "").toLowerCase(); // "over" | "under"
            totals[L] = totals[L] || {};
            if (!totals[L][k] || o.price > totals[L][k].price) totals[L][k] = { price: o.price, book: bk.title };
          }
        }
      }
    }
    return { id: ev.id, sportKey, home: ev.home_team, away: ev.away_team, commence: ev.commence_time, best, totals };
  });
  return { events, remaining, failed: false };
}

async function main() {
  let old = null;
  try { old = JSON.parse(readFileSync("odds.json", "utf8")); } catch {}
  const oldFootball = old?.sports?.football || [];
  const age = (Date.now() - new Date(old?.updatedAt || 0).getTime()) / 3600000;
  if (oldFootball.length && age < MIN_AGE_HOURS) {
    console.log(`odds are ${age.toFixed(1)}h old; not fetching yet.`);
    return;
  }
  const out = { updatedAt: new Date().toISOString(), remaining: null, sports: {} };
  let asked = 0, failures = 0;
  for (const [cat, keys] of Object.entries(SPORTS)) {
    out.sports[cat] = [];
    for (const k of keys) {
      asked++;
      let res = { events: [], remaining: null, failed: true };
      try { res = await fetchSport(k); } catch (e) { console.error(k, e.message); }
      if (res.remaining != null) out.remaining = res.remaining;
      if (res.failed) {
        failures++;
        res.events = (old?.sports?.[cat] || []).filter((e) => e.sportKey === k); // keep what we had
      }
      out.sports[cat].push(...res.events);
    }
    out.sports[cat].sort((a, b) => new Date(a.commence) - new Date(b.commence));
    console.log(`${cat}: ${out.sports[cat].length} events`);
  }
  if (asked && failures === asked) { console.error("Every request failed; odds.json left as it was."); process.exit(1); }
  writeFileSync("odds.json", JSON.stringify(out, null, 2));
  console.log("odds.json written. Requests remaining:", out.remaining);
}
main().catch((e) => { console.error(e); process.exit(1); });
