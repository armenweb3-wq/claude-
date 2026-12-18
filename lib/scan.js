/*
 * Reads a photo of a betting slip with Claude, and turns the answer into a bet the app can settle.
 * The photo goes from the phone straight to Anthropic, with the key typed into Settings on that phone.
 * Plain fetch on purpose: the site is static files with no build step, so there is no SDK to bundle.
 */
(function (g) {
  const TYPES = ["team_win", "draw", "over_goals", "under_goals", "btts", "double_chance", "other"];
  const nullable = (type) => ({ anyOf: [{ type }, { type: "null" }] });
  const object = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
  const SCHEMA = object({
    is_slip: { type: "boolean" },
    stake: nullable("number"), currency: nullable("string"), total_odds: nullable("number"),
    games: { type: "array", items: object({
      home: { type: "string" }, away: { type: "string" },
      kickoff: nullable("string"), pick: { type: "string" },
      type: { type: "string", enum: TYPES }, team: nullable("string"), line: nullable("number"), odds: nullable("number"),
    }) },
  });
  const PROMPT = `This is a photo of a betting slip. Read what is printed; do not guess what you cannot read (use null).
Team names: give the usual English club name. kickoff: ISO 8601 date-time of the game if printed (today is TODAY), else null.
pick: the selection in short plain words. type: team_win (a side to win, set team), draw, over_goals / under_goals (full-match total goals only, set line, e.g. 2.5),
btts (both teams score: yes only), double_chance (a side to win or draw, set team), other (anything else: handicaps, corners, half-time, players, "no" selections).
If the photo is not a betting slip, set is_slip to false and games to [].`;

  function request(key, base64, today) {
    return {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-beta": "server-side-fallback-2026-07-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({
        model: "claude-opus-5-5", max_tokens: 8000, fallbacks: "default",
        output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        messages: [{ role: "user", content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: base64 } },
          { type: "text", text: PROMPT.replace("TODAY", today) },
        ] }],
      }),
    };
  }

  async function read(key, base64, today, fetcher) {
    let r, j;
    try { r = await (fetcher || fetch)("https://api.anthropic.com/v1/messages", request(key, base64, today)); j = await r.json(); }
    catch { throw new Error("Couldn't reach the reader. Check your internet and try again."); }
    if (!r.ok) {
      if (r.status === 401) throw new Error("That key was not accepted. Check it in Settings.");
      if (/credit balance/i.test((j.error && j.error.message) || "")) throw new Error("The Anthropic account has no credit left.");
      throw new Error("The reader said no: " + ((j.error && j.error.message) || r.status));
    }
    if (j.stop_reason !== "end_turn") throw new Error("The reader couldn't finish this photo. Try a clearer one.");
    const text = (j.content.find((b) => b.type === "text") || {}).text;
    const slip = JSON.parse(text);
    if (!slip.is_slip || !slip.games.length) throw new Error("That doesn't look like a betting slip. Try again with the whole slip in the picture.");
    return slip;
  }

  // Whatever was read is shown on the page, so anything that could be markup is removed.
  const clean = (s) => String(s == null ? "" : s).replace(/[<>&"`]/g, " ").trim().slice(0, 80);

  // The checked form -> a bet in the same shape as the app's own, so it settles the same way.
  function toBet(form, now) {
    const selections = form.games.map((x) => {
      const home = clean(x.home), away = clean(x.away), type = TYPES.includes(x.type) ? x.type : "other";
      const team = /team_win|double_chance/.test(type) ? clean(x.team) : undefined;
      const line = /over_goals|under_goals/.test(type) ? Number(x.line) : undefined;
      const unsure = (team !== undefined && !team) || (line !== undefined && !(line > 0));
      return { label: clean(x.pick) || "Bet", type: unsure ? "other" : type, team, line, match: home + " vs " + away, kickoff: x.kickoff || undefined };
    });
    const t = now || new Date();
    return {
      leg: t.getTime(), date: t.toISOString().slice(0, 10), package: true, scanned: true,
      match: "Slip: " + selections.map((s) => s.match).join(" + "),
      kickoff: selections.map((s) => s.kickoff).filter(Boolean).sort().pop(),
      selections, stake: Number(form.stake), odds: Number(form.odds), currency: clean(form.currency).slice(0, 4), result: "pending", returnAmount: 0,
    };
  }

  g.Scan = { read, request, toBet, clean, TYPES };
})(globalThis);
