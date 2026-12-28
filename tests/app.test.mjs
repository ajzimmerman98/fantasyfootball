// The app in a real browser (Chromium via Playwright), with every outside service answered by tests/helpers/world.mjs.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openApp, newEnv, closeBrowser, text } from "./helpers/app.mjs";
import { state } from "./helpers/world.mjs";
import * as world from "./helpers/world.mjs";

after(closeBrowser);
const build = async (page, source = "boone") => {
  await page.selectOption("#rsrc", source);
  await page.click("#go");
  await page.waitForFunction(() => / updated |err/.test(document.getElementById("status").innerHTML), null, { timeout: 30000 });
};
// The i-th league card, read with everything opened up (leagues already set and benches are collapsed)
const card = async (page, i) => {
  await page.$$eval("#out details", (ds) => ds.forEach((d) => { d.open = true; }));
  const els = await page.$$("#out > .card");
  return (await els[i].innerText()).replace(/\s+/g, " ").trim();
};

test("lineup: rankings, projected points, matchup preview, kickoff, weather and locked players", async () => {
  const { page, errors } = await openApp();
  await build(page);
  assert.match(await text(page, "#status"), /Season 2026, week 8\. 2 league\(s\)\. Justin Boone's rankings updated/);
  // Both leagues are already set: collapsed to one line each, with the chance to win
  assert.equal(await page.$$eval("#out > details.lg.set:not([open])", (e) => e.length), 2);
  assert.match(await text(page, "#out > .card summary"), /^Sleeper League ✓ Lineup is set · \d+% to win/);
  // Summary bar: everything is set, so no buttons to jump to
  assert.match(await text(page, "#out .sumbar"), /^All 2 lineups are set$/);
  // Each league links to itself in Sleeper
  assert.equal(await page.$eval("#out .card a.openl", (a) => a.href), "https://sleeper.com/leagues/L1");
  const c = await card(page, 0);
  assert.match(c, /Week 8 vs Rival FC \d+% to win/);
  assert.match(c, /Projected: you [\d.]+ · them [\d.]+/);
  assert.match(c, /score 12\.5–8\.1/);
  assert.match(c, /Josh Allen QB BUF Sun .*@ MIA ?Very windy/);   // outdoor game, 22 mph forecast
  assert.match(c, /Bijan Robinson RB ATL.*vs NYJ/);               // ATL has a roof: no weather flags
  assert.doesNotMatch(c, /Bijan Robinson RB ATL[^|]*Windy/);
  // Players whose game has started are faded with a 🔒, and no kickoff line
  assert.match(await page.$eval("#out .slot.lk", (e) => e.innerText), /🔒/);
  assert.ok(await page.$$eval("#out .slot.lk", (e) => e.some((x) => /Jameson Williams/.test(x.innerText))), "Jameson Williams (DET, in progress) is locked");
  assert.doesNotMatch(c, /Locked ·|No game this week/);
  // Ranks: QBs their QB rank; RB/WR/TE their position rank and FLEX rank
  assert.match(c, /Josh Allen QB BUF .* QB1 24\.1 pts/);
  assert.match(c, /Bijan Robinson RB ATL .* RB2 · FLEX \d+ /);
  assert.match(c, /🔒 3 starters already playing or done, so they stay put\./); // Jameson Williams and T.J. Hockenson (in progress), DK Metcalf (final)
  assert.match(c, /24\.1 pts/);
  assert.ok(!(await page.$("#out .tv")), "no trade value tags on the Lineup tab");
  assert.match(c, /Breece Hall RB NYJ UNRANKED Sun/);        // has a game, so not "bye?"                                    // Sleeper projection for Josh Allen
  // Locked players aren't moved: Germie Bernard (PIT, final) stays on the bench, Metcalf (PIT) stays in
  assert.doesNotMatch(c, /Start Germie Bernard/);
  assert.doesNotMatch(c, /bench DK Metcalf/);
  assert.match(await card(page, 1), /Half League/);
  assert.deepEqual(errors, []);
});

test("lineup: empty spot suggests a free agent; summary bar jumps to leagues that need changes", async () => {
  state.injuries = { "7": "Out" }; // Josh Allen is out: Drake Maye replaces him in L1; L2 has no other QB
  try {
    const { page, errors } = await openApp();
    await build(page);
    assert.match(await text(page, "#out .sumbar"), /^2 of 2 leagues need changes · 0 set Sleeper League · 1 swap Half League · 1 empty spot$/);
    // The empty QB spot in L2: the best-ranked QB on no roster in that league, whose game hasn't started
    const half = await card(page, 1);
    assert.match(half, /QB Nobody eligible ➕ Pick up (.+) QB (BUF|MIA|NYJ|ATL|SEA|KC|JAX|CAR|NE|LV) Sun .*QB\d+/);
    assert.doesNotMatch(half, /Pick up (Josh Allen|Drake Maye)/); // out, or on a roster in this league
    // Jump buttons open the league
    await page.$$eval("#out details.lg", (ds) => ds.forEach((d) => { d.open = false; }));
    await page.click("#out .sumbar button.jump:has-text('Half League')");
    assert.equal(await page.$eval("#out details.lg:has(summary b:text-is('Half League'))", (d) => d.open), true);
    assert.deepEqual(errors, []);
  } finally { state.injuries = {}; }
});

test("new version banner: shown when the app's files change while it's open", async () => {
  const { page, errors } = await openApp();
  const shown = await page.evaluate(async () => {
    let size = 100;
    window.fetch = async () => new Response("", { headers: { etag: `"6b0b9794-${size}"` } });
    await checkForUpdate(true);            // first look: remembers the current files
    const before = !!document.getElementById("upd");
    await checkForUpdate(true);            // unchanged
    const same = !!document.getElementById("upd");
    size = 101;                            // a file changed
    await checkForUpdate(true);
    return [before, same, document.getElementById("upd")?.innerText];
  });
  assert.deepEqual(shown.slice(0, 2), [false, false]);
  assert.match(shown[2], /A new version is available\s*Reload/);
  assert.deepEqual(errors, []);
});

test("guillotine: chop line on the Lineup tab, chop odds, just-chopped free agents; hidden once you're chopped", async () => {
  state.guillotine = "alive";
  try {
    const { page, errors } = await openApp();
    await build(page);
    assert.match(await text(page, "#status"), /3 league\(s\)/);
    const chop = await card(page, 2);
    assert.match(chop, /^Chop League .*\d+% chop risk/);
    assert.match(chop, /🪓 Week 8 · 3 teams left \d+% chop risk Projected: you [\d.]+ \(\d(st|nd|rd) of 3\) · lowest: (rival|underdog) [\d.]+/);
    assert.doesNotMatch(chop, /Week 8 vs/);              // no head-to-head opponent
    assert.doesNotMatch(chop, /gone/);                   // the chopped team isn't counted
    // Power Rankings: chopped team left out; chop odds instead of playoff odds
    await page.click("#tb_power");
    await page.selectOption("#pw_src", "wk:sleeper");
    await page.click("#pw_go");
    await page.waitForSelector("#pw_ui:not([hidden])", { timeout: 30000 });
    await page.selectOption("#pw_league", "2");
    await page.waitForFunction(() => /Chop odds/.test(document.getElementById("po_out").textContent) && /teams left/.test(document.getElementById("po_out").textContent), null, { timeout: 30000 });
    const po = await text(page, "#po_out");
    assert.match(po, /Week 8: 3 of 4 teams left/);
    assert.match(po, /aj \(you\) (\d+%|<1%|>99%)/);
    assert.doesNotMatch(po, /gone/);
    assert.doesNotMatch(await text(page, "#pw_out"), /gone/);
    // Free Agents: last week's chopped players are flagged
    await page.click("#tb_fa");
    await page.selectOption("#fa_src", "ecr:week");
    await page.click("#fa_go");
    await page.waitForSelector("#fa_ui:not([hidden])", { timeout: 30000 });
    await page.selectOption("#fa_league", "2");
    await page.selectOption("#fa_pos", "WR");
    await page.waitForFunction(() => /Just chopped/.test(document.getElementById("fa_out").textContent), null, { timeout: 30000 });
    assert.match(await text(page, "#fa_out"), /DK Metcalf WR PIT .*🪓 Just chopped \(week 7\)/);
    assert.deepEqual(errors, []);
  } finally { state.guillotine = null; }
  // Chopped: the league is gone from every tab
  state.guillotine = "chopped";
  try {
    const { page, errors } = await openApp();
    await build(page);
    assert.match(await text(page, "#status"), /2 league\(s\)/);
    assert.doesNotMatch(await text(page, "#out"), /Chop League/);
    await page.click("#tb_trade");
    await page.click("#tr_go");
    await page.waitForSelector("#tr_ui:not([hidden])", { timeout: 30000 });
    assert.doesNotMatch(await text(page, "#tr_league"), /Chop League/);
    assert.deepEqual(errors, []);
  } finally { state.guillotine = null; }
});

test("dynasty: taxi squad and injured reserve shown on the lineup card", async () => {
  state.taxi = true;
  try {
    const { page, errors } = await openApp();
    await build(page);
    const c = await card(page, 0);
    assert.match(c, /Taxi squad \(1\) TAXI Tetairoa McMillan WR CAR/);
    assert.deepEqual(errors, []);
  } finally { state.taxi = false; }
});

test("lineup: every rankings source builds; saved lineups are kept per source", async () => {
  const env = newEnv();
  const { page, errors } = await openApp({ env, query: "?owner", connect: true });
  for (const s of ["boone", "ecr", "sleeper"]) await build(page, s);
  await build(page, "boone");
  await page.waitForSelector("#saved .sv");
  const rows = env.DB._db.prepare("SELECT league_id, source, scoring FROM lineup_builds ORDER BY league_id, source").all().map((r) => `${r.league_id}/${r.source}/${r.scoring}`);
  assert.deepEqual(rows, ["L1/boone/PPR", "L1/ecr/PPR", "L1/sleeper/PPR", "L2/boone/HALF", "L2/ecr/HALF", "L2/sleeper/HALF"]);
  const saved = await text(page, "#saved");
  assert.doesNotMatch(saved, /Expired/, "fresh builds aren't expired");
  const result = JSON.parse(env.DB._db.prepare("SELECT result FROM lineup_builds WHERE league_id = 'L1' AND source = 'boone'").get().result);
  assert.equal(result.matchup.opp, "Rival FC");
  await page.click("#saved details summary");
  assert.match(await text(page, "#saved details"), /vs (Rival FC|rival): projected [\d.]+–[\d.]+ · \d+% to win|Half League/);
  assert.deepEqual(errors, []);
});

test("ESPN: a just-entered league id loads on the next build; a wrong SWID is called out", async () => {
  const env = newEnv();
  const { page, errors } = await openApp({ env, query: "?owner", connect: true });
  await page.fill("#espn_ids", "1126044");
  await page.dispatchEvent("#espn_ids", "change");
  await build(page);                              // straight away, before the profile save lands
  await page.waitForSelector("#out .card summary b:has-text('Office League · ESPN')", { state: "attached" });
  assert.ok(await page.$eval("#l_warn", (e) => e.hidden), "no ESPN warning");
  env.ESPN_SWID = "SOMEONE-ELSE";
  await build(page);
  assert.match(await text(page, "#l_warn"), /ESPN league 1126044: none of the teams belongs to the ESPN_SWID account/);
  delete env.ESPN_S2;
  await build(page);
  assert.match(await text(page, "#l_warn"), /doesn't have the ESPN_S2 and ESPN_SWID secrets/);
  assert.deepEqual(errors, []);
});

test("week: once every game of Sleeper's week is final, the app is on the next week", async () => {
  state.finalWeeks = [8];
  try {
    const { page, errors } = await openApp();
    await build(page, "ecr");
    await page.waitForFunction(() => /Season 2026, week 9\./.test(document.getElementById("status").textContent), null, { timeout: 30000 });
    await page.click("#tb_fa");
    await page.selectOption("#fa_src", "ecr:week");
    await page.click("#fa_go");
    await page.waitForFunction(() => /FantasyPros week 9 rankings/.test(document.getElementById("fa_status").textContent), null, { timeout: 30000 });
    // Boone's trade value charts are still week 8's: said plainly on the Trades tab
    await page.click("#tb_trade");
    await page.waitForFunction(() => /week 9 trade value charts aren't out yet, so these are his week 8 charts/.test(document.getElementById("tr_warn").textContent), null, { timeout: 30000 });
    assert.deepEqual(errors, []);
  } finally { state.finalWeeks = []; }
});

test("feed health: a banner says when the saved copy is used", async () => {
  const env = newEnv();
  const first = await openApp({ env });
  await build(first.page, "ecr");                 // live load, saved by the Worker
  assert.ok(await first.page.$eval("#l_warn", (e) => e.hidden));
  state.fpDown = true;
  try {
    const { page } = await openApp({ env });      // new page: no in-app cache
    await build(page, "ecr");
    assert.match(await text(page, "#l_warn"), /FantasyPros rankings couldn't be refreshed \(FantasyPros returned 503\), so you're seeing the saved copy from/);
  } finally { state.fpDown = false; }
});

test("free agents: rostered players excluded; trending adds; trade value trends", async () => {
  const { page, errors } = await openApp();
  await page.click("#tb_fa");
  await page.selectOption("#fa_src", "ecr:week");
  await page.click("#fa_go");
  await page.waitForSelector("#fa_ui:not([hidden])", { timeout: 30000 });
  const out = await text(page, "#fa_out");
  for (const rostered of ["Jaxon Smith-Njigba", "Kenneth Walker", "Parker Washington", "Bijan Robinson"]) assert.ok(!out.includes(rostered), rostered);
  assert.match(out, /Over your starter/);
  await page.selectOption("#fa_src", "tvboone:ros");
  await page.click("#fa_go");
  await page.waitForFunction(() => /Ranked by Justin Boone's trade value/.test(document.getElementById("fa_status").textContent), null, { timeout: 30000 });
  // The status line is set just before the list is drawn
  await page.waitForFunction(() => /Value \d+/.test(document.getElementById("fa_out").textContent), null, { timeout: 30000 });
  assert.match(await text(page, "#fa_out"), /Value \d+ \(▲\d+\)/);
  assert.deepEqual(errors, []);
});

test("trades: Justin Boone week-over-week and FantasyCalc 30-day trends; trade ideas", async () => {
  const { page, errors } = await openApp();
  await page.click("#tb_trade");
  await page.click("#tr_go");
  await page.waitForSelector("#tr_ui:not([hidden])", { timeout: 30000 });
  await page.waitForSelector("#tr_mine .tp", { timeout: 30000 }); // the rows come after the league's team names load
  assert.ok((await page.$$("#tr_mine .tr-up, #tr_mine .tr-dn, #tr_theirs .tr-up, #tr_theirs .tr-dn")).length > 0, "Boone trend arrows");
  await page.click("#tr_gen");
  assert.match(await text(page, "#tr_ideas"), /Your starting lineup is worth \d+/);
  // Rank mode: each player shows his position rank in Justin Boone's chart
  await page.selectOption("#tr_trend", "rank");
  assert.match(await text(page, "#tr_mine"), /\b(QB|RB|WR|TE)\d+\b/);
  await page.selectOption("#tr_trend", "value");
  await page.selectOption("#tr_vsrc", "fc");
  await page.waitForFunction(() => /FantasyCalc values/.test(document.getElementById("tr_status").textContent), null, { timeout: 30000 });
  // The league's format line is redrawn just after the status
  await page.waitForFunction(() => /FantasyCalc values for this league/.test(document.getElementById("tr_fmt").textContent), null, { timeout: 30000 });
  assert.deepEqual(errors, []);
});

test("dynasty leagues: Dynasty Daddy or KeepTradeCut values on every tab; redraft leagues keep theirs", async () => {
  const { parseDynasty } = await import("../worker/src/dynasty.js");
  const dd = parseDynasty(JSON.parse(world.fixtures.dynasty[14])), ktc = parseDynasty(JSON.parse(world.fixtures.dynasty[0]));
  const v1 = (list, name) => list.find((p) => p.name === name).v1;
  state.dynasty = ["L1"];
  try {
    const { page, errors } = await openApp();
    await page.click("#tb_trade");
    await page.click("#tr_go");
    await page.waitForSelector("#tr_mine .tp", { timeout: 30000 });
    assert.ok(!(await page.$eval("#tr_dyn", (e) => e.hidden)), "the dynasty values choice shows");
    await page.selectOption("#tr_league", "0");
    assert.match(await text(page, "#tr_fmt"), /Dynasty Daddy dynasty values for this league: 1QB/);
    // Josh Allen by Sleeper id; Kenneth Walker (Kenneth Walker III, no id) by name
    const ui = async () => text(page, "#tr_ui");
    assert.match(await ui(), new RegExp(`Josh Allen QB BUF ${v1(dd, "Josh Allen")}\\b`));
    await page.selectOption("#tr_team", { index: 0 });
    assert.match(await ui(), new RegExp(`Kenneth Walker RB KC ${v1(dd, "Kenneth Walker III")}\\b`));
    assert.match(await text(page, "#tr_status"), /Dynasty leagues: Dynasty Daddy values/);
    await page.selectOption("#tr_dsrc", "ktc");
    await page.waitForFunction(() => /KeepTradeCut dynasty values/.test(document.getElementById("tr_fmt").textContent), null, { timeout: 30000 });
    assert.match(await ui(), new RegExp(`Josh Allen QB BUF ${v1(ktc, "Josh Allen")}\\b`));
    // The redraft league still uses the chosen trade values
    await page.selectOption("#tr_league", "1");
    await page.waitForFunction(() => /Justin Boone's values for this league/.test(document.getElementById("tr_fmt").textContent), null, { timeout: 30000 });
    // Free agents ranked by value: the dynasty league ranks by KeepTradeCut
    await page.click("#tb_fa");
    await page.selectOption("#fa_src", "tvfc:ros");
    await page.click("#fa_go");
    await page.waitForFunction(() => /KeepTradeCut dynasty values · 1QB values/.test(document.getElementById("fa_out").textContent), null, { timeout: 30000 });
    assert.match(await text(page, "#fa_out"), /Value \d+/);
    // Power rankings by trade values: the dynasty league uses KeepTradeCut too
    await page.click("#tb_power");
    await page.selectOption("#pw_src", "fc");
    await page.waitForFunction(() => /Dynasty leagues: KeepTradeCut values/.test(document.getElementById("pw_status").textContent), null, { timeout: 30000 });
    assert.deepEqual(errors, []);
  } finally { state.dynasty = []; }
});

test("dynasty trade ideas: win now measures this season's lineup, still fair by dynasty value", async () => {
  state.dynasty = ["L1"];
  try {
    const { page, errors } = await openApp();
    await page.click("#tb_trade");
    await page.click("#tr_go");
    await page.waitForSelector("#tr_mine .tp", { timeout: 30000 });
    await page.selectOption("#tr_league", "0");
    await page.waitForFunction(() => !document.getElementById("tr_goal").hidden, null, { timeout: 30000 });
    const ideas = async (goal) => {
      await page.selectOption("#tr_goal", goal);
      await page.click("#tr_gen");
      await page.waitForFunction(() => /Trade idea|No trades/.test(document.getElementById("tr_ideas").textContent), null, { timeout: 30000 });
      return text(page, "#tr_ideas");
    };
    assert.match(await ideas("overall"), /by Dynasty Daddy values/);
    const now = await ideas("now");
    assert.match(now, /^Win now: your starting lineup is worth \d+ this season by Justin Boone's values\. Ideas that raise it, fair by Dynasty Daddy dynasty values/);
    assert.match(now, /Lineup \+\d+ this season/);
    assert.match(now, /now \d+/);
    // Fair by dynasty value: you never get more than a small margin over what you give
    for (const [, g, r] of now.matchAll(/dynasty value (\d+) → (\d+)/g)) assert.ok(+r - +g <= Math.max(3, Math.round(0.08 * Math.max(+g, +r))), `${g} → ${r}`);
    // A redraft league has no goal choice
    await page.selectOption("#tr_league", "1");
    await page.waitForFunction(() => document.getElementById("tr_goal").hidden, null, { timeout: 30000 });
    assert.deepEqual(errors, []);
  } finally { state.dynasty = []; }
});

test("dynasty switch: a league can be marked dynasty (or not) by hand", async () => {
  state.dynasty = ["L2"]; // Sleeper calls L2 dynasty; L1 isn't marked (say it was set up as a keeper league)
  try {
    const { page, errors } = await openApp();
    await page.click("#tb_trade");
    await page.click("#tr_go");
    await page.waitForSelector("#tr_mine .tp", { timeout: 30000 });
    await page.selectOption("#tr_league", "0");
    await page.waitForFunction(() => /Justin Boone's values for this league/.test(document.getElementById("tr_fmt").textContent), null, { timeout: 30000 });
    assert.equal(await page.isChecked("#tr_isdyn"), false);
    assert.ok(await page.$eval("#tr_goal", (e) => e.hidden));
    await page.check("#tr_isdyn");
    await page.waitForFunction(() => /Dynasty Daddy dynasty values for this league/.test(document.getElementById("tr_fmt").textContent), null, { timeout: 30000 });
    assert.ok(!(await page.$eval("#tr_goal", (e) => e.hidden)), "win now option shows");
    assert.ok(!(await page.$eval("#tr_dyn", (e) => e.hidden)), "dynasty values choice shows");
    // And Sleeper's own dynasty league can be switched back to redraft values
    await page.selectOption("#tr_league", "1");
    await page.waitForFunction(() => /Dynasty Daddy dynasty values for this league/.test(document.getElementById("tr_fmt").textContent) && document.getElementById("tr_isdyn").checked, null, { timeout: 30000 });
    await page.uncheck("#tr_isdyn");
    await page.waitForFunction(() => /Justin Boone's values for this league/.test(document.getElementById("tr_fmt").textContent), null, { timeout: 30000 });
    // Remembered after a reload
    await page.reload();
    await page.click("#tb_trade");
    await page.click("#tr_go");
    await page.waitForSelector("#tr_mine .tp", { timeout: 30000 });
    await page.selectOption("#tr_league", "0");
    await page.waitForFunction(() => /Dynasty Daddy dynasty values for this league/.test(document.getElementById("tr_fmt").textContent), null, { timeout: 30000 });
    assert.deepEqual(errors, []);
  } finally { state.dynasty = []; }
});

test("test copy (…/staging/): its own Worker, its own storage, a banner; the live copy is untouched", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const { STAGING_WORKER, WORKER } = await import("./helpers/app.mjs");
  // The site as the Pages workflow builds it: the app's files under staging/
  const site = fs.mkdtempSync(path.join(os.tmpdir(), "site-")), dir = path.join(site, "staging");
  fs.mkdirSync(dir);
  for (const f of ["index.html", "manifest.webmanifest", "sw.js", "css", "js", "icons"]) fs.cpSync(path.join(world.ROOT, f), path.join(dir, f), { recursive: true });
  const calls = [];
  const { page, errors } = await openApp({ app: "file://" + path.join(dir, "index.html"), workerCalls: calls });
  assert.match(await text(page, "#stage"), /Test version/);
  assert.match(await page.title(), /^TEST · /);
  await build(page, "boone");
  assert.ok(calls.length && calls.every((u) => u.startsWith(STAGING_WORKER)), "only the test Worker is called");
  const keys = await page.evaluate(() => Object.keys(localStorage));
  assert.ok(keys.includes("stg_user") && !keys.includes("user"), "its storage keys are separate: " + keys.join(","));
  // The live copy shows no banner and uses the live Worker
  const live = [], l = await openApp({ workerCalls: live });
  assert.equal(await l.page.$("#stage"), null);
  await build(l.page, "boone");
  assert.ok(live.length && live.every((u) => u.startsWith(WORKER)), "the live copy uses the live Worker");
  assert.deepEqual(errors, []);
  fs.rmSync(site, { recursive: true, force: true });
});

test("power rankings: every option ranks both teams", async () => {
  const { page, errors } = await openApp();
  await page.click("#tb_power");
  for (const src of ["boone", "ecr", "fc", "wk:boone", "wk:ecr", "wk:sleeper"]) {
    await page.evaluate(() => { document.getElementById("pw_status").textContent = ""; }); // clear first: a cached switch finishes instantly
    await page.selectOption("#pw_src", src);
    if (src === "boone") await page.click("#pw_go");
    await page.waitForFunction(() => /updated|trade values\./.test(document.getElementById("pw_status").textContent), null, { timeout: 30000 });
    assert.equal((await page.$$("#pw_out details.pw")).length, 2, src);
  }
  assert.deepEqual(errors, []);
});

test("history: season wrap-up for your team, with a recap to share", async () => {
  const { page, errors } = await openApp();
  await page.click("#tb_hist");
  await page.click("#hi_go");
  await page.waitForFunction(() => /games\./.test(document.getElementById("hi_status").textContent), null, { timeout: 30000 });
  const w = await text(page, "#hi_out .wrap");
  assert.match(w, /^Season wrap-up 2026 1st of 2 so far Through week 7 of the regular season\./);
  assert.match(w, /Record 7-0 1st in points for \([\d,]+\) · 2nd most against \([\d,]+\) · all-play 7-0/);
  assert.match(w, /Best week [\d.]+ [\d.]+–[\d.]+ vs rival, week \d/);
  assert.match(w, /MVP DK Metcalf \d+ pts in your lineup/);
  assert.match(w, /Best pickup Germie Bernard \d+ pts after you added him in week 2 for \$12/);
  assert.match(w, /Trade -[\d.]+ Week 3: got Drake Maye/);         // the only trade, and it cost points
  assert.match(w, /Draft A\+ \d+ pts from your picks/);
  assert.match(w, /Left on the bench 0 Every week was your best lineup/);
  assert.match(w, /League awards Most points: aj/i);
  assert.match(await page.evaluate(() => HI.wrapText), /^Sleeper League · 2026 season \(through week 7\)\n1st of 2 so far · 7-0 · [\d,]+ points \(1st\)\n/);
  // Bench and finish on a made-up finished season: week 1 a loss the best lineup would have won, then a title
  const r = await page.evaluate(() => {
    const s = { season: 2025, done: true, weeks: 2, champ: "A", playoffs: ["A", "B"], places: { A: 1, B: 2 }, starts: [], trades: [], adds: [], draft: [],
      games: [[1, "A", 90, "B", 100], [2, "A", 120, "B", 80]], opt: [[1, "A", 90, 112.5, 0], [2, "A", 120, 120]] };
    return hiWrap(s, "A", { pickups: [], trades: [] });
  });
  assert.equal(r.finish, "🏆 Champion");
  assert.equal(r.left, 22.5);
  assert.equal(r.couldWin, 1);
  assert.equal(r.tough.w, 1);
  assert.deepEqual(errors, []);
});

test("history: standings, head-to-head and records for the league", async () => {
  const { page, errors } = await openApp();
  await page.click("#tb_hist");
  await page.click("#hi_go");
  await page.waitForFunction(() => /games\./.test(document.getElementById("hi_status").textContent), null, { timeout: 30000 });
  const out = await text(page, "#hi_out");
  for (const s of ["Champions", "All-time standings", "Head-to-head", "League records", "Luck index", "Season by season"]) assert.ok(out.includes(s), s);
  // Draft recap: grades for both managers, steals and busts with real names
  assert.match(out, /Draft recap 2026 Grades by the points each manager's picks scored so far\./);
  assert.match(out, /A\+ · (aj|rival) [\d,]+ Best pick: /);
  assert.match(out, /F · (aj|rival) [\d,]+ Best pick: /);
  assert.match(out, /Biggest steals .*round \d+, pick \d+ · finished #\d+ among drafted players/i);
  assert.match(out, /Biggest busts Jaxon Smith-Njigba WR -\d+ rival · round 1, pick 2/i);
  // Trade (week 3): aj got Drake Maye; rival got Jalen Coker and aj's 2027 round 2 pick
  assert.match(out, /Trades 1 trade · most active: /);
  assert.match(out, /2026 week 3 (aj|rival) won by [\d.]+ so far/);
  assert.match(out, /aj got Drake Maye QB [\d.]+/);
  assert.match(out, /rival got Jalen Coker WR, 2027 round 2 [\d.]+/);
  // Pickups: Germie Bernard off waivers for $12 in week 2
  assert.match(out, /Best pickups .*Germie Bernard WR \d+ aj · 2026 week 2 · \$12/);
  assert.match(out, /Most moves (aj|rival) 1 · (aj|rival) 1/i);
  assert.deepEqual(errors, []);
});

test("layout: no sideways scrolling on any tab at phone widths", async () => {
  for (const width of [320, 375, 430]) {
    const { page } = await openApp({ width });
    for (const tab of ["lineup", "fa", "weather", "trade", "power", "hist"]) {
      await page.click(`#tb_${tab}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `${tab} at ${width}`);
    }
  }
});

test("sync section is hidden unless opened with ?owner", async () => {
  const friend = await openApp();
  assert.ok(await friend.page.$eval("#sync", (e) => e.hidden));
  const owner = await openApp({ query: "?owner" });
  assert.ok(!(await owner.page.$eval("#sync", (e) => e.hidden)));
});

test("install as an app: manifest, icons and offline start", async () => {
  const http = await import("node:http"), fs = await import("node:fs"), path = await import("node:path");
  const { ROOT } = await import("./helpers/world.mjs"), { launch } = await import("./helpers/app.mjs");
  const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".png": "image/png" };
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const ctx = await (await launch()).newContext();
  try {
    await ctx.route(/^https:\/\//, (r) => r.abort()); // no outside data needed here
    const page = await ctx.newPage(), base = `http://127.0.0.1:${server.address().port}/`;
    await page.goto(base);
    const man = await page.evaluate(async () => {
      const l = document.querySelector("link[rel=manifest]"), m = await (await fetch(l.href)).json();
      return { name: m.name, display: m.display, icons: await Promise.all(m.icons.map(async (i) => (await fetch(new URL(i.src, l.href))).ok)) };
    });
    assert.deepEqual(man, { name: "Boone Lineups", display: "standalone", icons: [true, true] });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller));
    await ctx.setOffline(true);
    await page.reload();
    assert.equal(await page.title(), "Boone Lineups");
    // The styles and every script file came from the saved copy too
    assert.equal(await page.evaluate(() => typeof showTab === "function" && typeof simulateSeason === "function"), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".tabs")).display), "grid");
  } finally { await ctx.close(); server.close(); }
});

test("tabs load on their own when the username is remembered; flipping back doesn't reload", async () => {
  const calls = [];
  const { page, errors } = await openApp({ remembered: true, sleeperCalls: calls });
  // The Lineup tab builds without a click
  await page.waitForFunction(() => / updated /.test(document.getElementById("status").textContent), null, { timeout: 30000 });
  assert.match(await text(page, "#out"), /Sleeper League/);
  await page.click("#tb_fa");
  await page.waitForSelector("#fa_ui:not([hidden])", { timeout: 30000 });
  await page.click("#tb_power");
  await page.waitForFunction(() => document.querySelectorAll("#pw_out details.pw").length === 2, null, { timeout: 30000 });
  await page.click("#tb_weather");
  await page.waitForFunction(() => /Week 8/.test(document.getElementById("w_status").textContent), null, { timeout: 30000 });
  // Back to Lineup: already loaded, so no new Sleeper requests
  const before = calls.length;
  await page.click("#tb_lineup");
  await page.waitForTimeout(500);
  assert.equal(calls.length, before);
  // The tabs share one Sleeper load within a minute: the user lookup happened once (the button always reloads)
  assert.equal(calls.filter((p) => p === "/v1/user/aj").length, 1);
  assert.deepEqual(errors, []);
});

test("no Doubtful or debug checkboxes; ?debug still shows the debug table", async () => {
  const plain = await openApp();
  assert.equal(await plain.page.$("#doubt"), null);
  assert.equal(await plain.page.$("#debug"), null);
  const dbg = await openApp({ query: "?debug" });
  await build(dbg.page);
  assert.ok((await dbg.page.$$("#out details.dbg")).length > 0);
});

test("playoff odds: the simulation behaves sensibly", async () => {
  const { page } = await openApp();
  const r = await page.evaluate(() => {
    // Seeded random numbers so the result is the same every run
    const rng = ((a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(42);
    const team = (id, w, mean) => ({ id, w, l: 7 - w, t: 0, pf: mean * 7, mean, meanNow: mean });
    const weeks = Array.from({ length: 6 }, (_, k) => k % 2 ? [[1, 2], [3, 4]] : [[1, 3], [2, 4]]);
    const even = simulateSeason({ teams: [1, 2, 3, 4].map((id) => team(id, 3, 110)), weeks, nPO: 2, sims: 4000, rng, me: 0 });
    const lop = simulateSeason({ teams: [team(1, 7, 140), team(2, 0, 90), team(3, 3, 110), team(4, 3, 110)], weeks, nPO: 2, sims: 4000, rng });
    const six = simulateSeason({ teams: Array.from({ length: 10 }, (_, k) => team(k + 1, 3, 110)), weeks: [[[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]], nPO: 6, sims: 500, rng });
    // Same standings; one run treats team strength as certain, the other allows for uncertainty
    const mk = (unc) => [team(1, 4, 125), team(2, 3, 105), team(3, 4, 112), team(4, 3, 110)].map((t) => ({ ...t, unc }));
    const sure = simulateSeason({ teams: mk(0), weeks, nPO: 2, sims: 20000, rng }), unsure = simulateSeason({ teams: mk(7), weeks, nPO: 2, sims: 20000, rng });
    return { sure: { po: sure.teams.map((t) => t.po) }, unsure: { po: unsure.teams.map((t) => t.po) }, even: even.teams.map((t) => t.po), what: even.what, lop: lop.teams.map((t) => ({ po: t.po, champ: t.champ })), sixByes: six.byes, order: bracketOrder(8) };
  });
  for (const p of r.even) assert.ok(Math.abs(p - 0.5) < 0.06, "even teams ~50%: " + p);
  assert.ok(r.what.win > r.what.lose + 0.2, "winning this week helps");
  assert.ok(r.lop[0].po > 0.99 && r.lop[1].po < 0.01, "7-0 juggernaut in, 0-7 out");
  assert.ok(r.lop[0].champ > 0.6);
  assert.equal(r.sixByes, 2);
  assert.ok(r.unsure.po[1] > r.sure.po[1] + 0.01 && r.unsure.po[0] < r.sure.po[0], "strength uncertainty pulls the weakest team up and the strongest down");
  assert.deepEqual(r.order, [1, 8, 4, 5, 2, 7, 3, 6]);
});

test("playoff odds card on the Power Rankings tab", async () => {
  const { page, errors } = await openApp();
  await page.click("#tb_power");
  await page.click("#pw_go");
  await page.waitForFunction(() => /Your playoff odds/.test(document.getElementById("po_out").textContent), null, { timeout: 30000 });
  const t = await text(page, "#po_out");
  assert.match(t, /Playoff odds 1 of 2 teams make it · 7 weeks left · 10,000 simulations\./);
  assert.match(t, /Your playoff odds: \d+% · if you win this week \d+% · if you lose \d+%/);
  assert.match(t, /aj \(you\) \d+% 4-3 now · projected [\d.]+ wins of 14 · title \d+%/);
  const odds = [...t.matchAll(/(?:aj \(you\)|Rival FC) (\d+)%/g)].map((m) => +m[1]);
  assert.equal(odds.length, 2);
  assert.ok(Math.abs(odds[0] + odds[1] - 100) <= 1, "one playoff spot: odds add up to 100%");
  assert.deepEqual(errors, []);
});

test("reminders card: explains what's needed when this browser can't get notifications", async () => {
  const { page, errors } = await openApp();
  // Collapsed to its title until tapped
  assert.match(await text(page, "#rem"), /🔔 Reminders/);
  assert.equal(await page.$eval("#rem", (e) => e.open), false);
  // ...and the title says why it can't be switched on here
  assert.match(await text(page, "#rem_state"), /not available in this browser|Home Screen/);
  await page.click("#rem summary");
  assert.match(await text(page, "#rem_note"), /can't show notifications|Home Screen/);
  assert.ok(await page.$eval("#rem_ctl", (e) => e.hidden));
  assert.deepEqual(errors, []);
});

test("lineup: swaps paired in kickoff order with ranks, points and close calls", async () => {
  const { state } = await import("./helpers/world.mjs");
  state.injuries = { "6": "Out" }; // Omar Cooper (FLEX, NYJ, Sunday) is out
  state.bench = ["31"];             // Tetairoa McMillan (WR, CAR, Sunday) is on my bench
  try {
    const { page, errors } = await openApp();
    await build(page);
    const c = await card(page, 0);
    assert.match(c, /Make these swaps 🔁 Start Tetairoa McMillan · bench Omar Cooper FLEX · Sun \d+:\d+ [AP]M · (WR\d+ · FLEX \d+|unranked) vs Out · 14\.2 vs 10\.5 pts/);
    // The league with a change comes first, open, and says what's needed; the one already set follows, collapsed.
    // Both can be opened and closed.
    const kinds = await page.$$eval("#out > .card", (e) => e.map((x) => `${x.tagName}:${x.open}:${x.querySelector("summary").innerText.replace(/\s+/g, " ").trim()}`));
    assert.match(kinds[0], /^DETAILS:true:Sleeper League 1 swap · \d+% to win/);
    assert.match(kinds[1], /^DETAILS:true:Half League ✓ Lineup is set/); // card() opened it to read it
    assert.doesNotMatch(c, /projections favor keeping Omar Cooper/, "an injured player isn't 'kept'");
    assert.deepEqual(errors, []);
  } finally { state.injuries = {}; state.bench = []; }
});

test("lineup: close-call notes and pairing rules", async () => {
  const { page } = await openApp();
  const r = await page.evaluate(() => {
    const mk = (id, pos, rp, extra = {}) => ({ id, name: id, pos, rp, pr: pos + rp, ...extra });
    const fits = (slot, pos) => (STRICT.has(slot) ? pos === slot : !!FLEX[slot]?.includes(pos));
    const gm = () => null;
    // Two changes: the RB coming in must take the RB's spot, not the TE's
    const pairs = pairSwaps([mk("rbIn", "RB", 10), mk("teIn", "TE", 30)], [mk("teOut", "TE", 40), mk("rbOut", "RB", 12)],
      { slots: ["RB", "TE"], starters: ["rbOut", "teOut"], line: [mk("rbIn", "RB", 10), mk("teIn", "TE", 30)], gm, fits });
    const close = (a, b) => a.rp !== Infinity && b.rp !== Infinity && Math.abs(a.rp - b.rp) <= CLOSE_RANKS;
    const html = swapsHtml(pairs, { rk: (c) => c.pr, ptsOf: (c) => ({ rbIn: 9, rbOut: 12, teIn: 8, teOut: 4 })[c.id], close });
    return { pairs: pairs.map((p) => `${p.in.id}>${p.out.id}`), text: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
  });
  assert.deepEqual(r.pairs.sort(), ["rbIn>rbOut", "teIn>teOut"]);
  assert.match(r.text, /Start rbIn · bench rbOut RB · RB10 vs RB12 · 9 vs 12 pts · close call · projections favor keeping rbOut/);
  assert.match(r.text, /Start teIn · bench teOut TE · TE30 vs TE40 · 8 vs 4 pts/);
  assert.doesNotMatch(r.text, /teOut[^S]*close call/);
});
