const test = require("node:test");
const assert = require("node:assert/strict");
const { createResultsController, createOddsController, validateResultWeeks, validateOddsWeeks, requireBundesligaKey, LEAGUES } = require("../Controllers/bundesligaCtrl");

// in-memory stand-ins for the mongoose models (just the calls the controllers make)
function fakeModel(uniqueFields) {
  const docs = [];
  const matches = (doc, filter) => Object.entries(filter).every(([field, want]) => doc[field] === want);
  const chain = (list) => ({
    sort: (spec) => { const [[field, dir]] = Object.entries(spec); return chain([...list].sort((a, b) => (a[field] > b[field] ? 1 : -1) * dir)); },
    lean: async () => list.map((doc) => ({ ...doc })),
  });
  return {
    docs,
    find: (filter) => chain(docs.filter((doc) => matches(doc, filter))),
    findOne: (filter) => {
      const found = docs.filter((doc) => matches(doc, filter));
      return { sort: (spec) => ({ lean: async () => (await chain(found).sort(spec).lean())[0] || null }), lean: async () => (found[0] ? { ...found[0] } : null) };
    },
    create: async (doc) => { if (uniqueFields && docs.some((item) => uniqueFields.every((f) => item[f] === doc[f]))) throw new Error("duplicate key"); docs.push({ ...doc }); return { ...doc }; },
    updateOne: async (filter, update) => {
      let doc = docs.find((item) => matches(item, filter)) || (uniqueFields && docs.find((item) => uniqueFields.every((field) => item[field] === filter[field])));
      if (!doc) { if (!update.$setOnInsert && !update.$set) return { matchedCount: 0 }; doc = { ...filter }; Object.assign(doc, update.$setOnInsert || {}); docs.push(doc); }
      if (update.$set) Object.assign(doc, update.$set);
      if (update.$addToSet) for (const [field, spec] of Object.entries(update.$addToSet)) doc[field] = [...new Set([...(doc[field] || []), ...spec.$each])];
      return { matchedCount: 1 };
    },
    deleteMany: async (filter) => { let n = 0; for (let i = docs.length - 1; i >= 0; i -= 1) if (matches(docs[i], filter)) { docs.splice(i, 1); n += 1; } return { deletedCount: n }; },
  };
}
const call = async (handler, req) => {
  let result;
  const res = { status(code) { this.code = code; return this; }, json(body) { result = { code: this.code, body }; return this; } };
  await handler(req, res);
  return result;
};
const matchRow = (i) => ({ home: `H${i}`, away: `A${i}`, ht: [1, 0], ft: [1, 1] });
const nine = (build) => Array.from({ length: 9 }, (_, i) => build(i));

test("the section knows only the Bundesliga, and refuses the other leagues, 10-match rounds and weeks beyond 34", () => {
  assert.deepEqual(LEAGUES, ["bundesliga"]);
  const good = { league: "bundesliga", weeks: [{ week: 1, leagueId: "7", matches: nine(matchRow) }] };
  assert.deepEqual(validateResultWeeks(good), []);
  assert.ok(validateResultWeeks({ ...good, league: "epl" }).length > 0);
  assert.ok(validateResultWeeks({ league: "bundesliga", weeks: [{ week: 35, leagueId: "7", matches: nine(matchRow) }] }).length > 0);
  assert.ok(validateResultWeeks({ league: "bundesliga", weeks: [{ week: 1, leagueId: "7", matches: [...nine(matchRow), matchRow(9)] }] }).length > 0, "a 10-match round is an EPL round, not a Bundesliga one");
  const odds = { league: "bundesliga", cycleId: "c", weeks: [{ week: 34, fixtures: nine((i) => ({ home: `H${i}`, away: `A${i}`, odds: { HTFT: { "1/X": 13.7, "2/X": 15 } } })) }] };
  assert.deepEqual(validateOddsWeeks(odds), []);
  assert.ok(validateOddsWeeks({ ...odds, league: "laliga" }).length > 0);
});

test("results: store rounds, keep the tally with version checks (409 on a stale save), and the wipe empties only this section", async () => {
  const Week = fakeModel(["league", "leagueId", "week"]);
  const Tally = fakeModel(["league"]);
  const c = createResultsController({ Week, Tally });
  const stored = await call(c.postWeeks, { body: { league: "bundesliga", weeks: [{ week: 1, leagueId: "7", matches: nine(matchRow) }, { week: 2, leagueId: "7", matches: nine(matchRow) }] } });
  assert.deepEqual([stored.code, stored.body.stored, Week.docs.length], [200, 2, 2]);
  await call(c.postWeeks, { body: { league: "bundesliga", weeks: [{ week: 2, leagueId: "7", matches: nine(matchRow) }] } });
  assert.equal(Week.docs.length, 2, "the same round again is an update, not a duplicate");
  const tally = { teams: { BVB: { missed: {} } }, season: 1 };
  assert.equal((await call(c.putTally, { params: { league: "epl" }, body: { tally, baseVersion: 0 } })).code, 400);
  assert.equal((await call(c.putTally, { params: { league: "bundesliga" }, body: { tally, baseVersion: 0 } })).body.version, 1);
  assert.equal((await call(c.putTally, { params: { league: "bundesliga" }, body: { tally, baseVersion: 0 } })).code, 409, "stale base version");
  assert.equal((await call(c.putTally, { params: { league: "bundesliga" }, body: { tally, baseVersion: 1 } })).body.version, 2);
  const all = await call(c.getAll, {});
  assert.deepEqual([all.body.leagues.bundesliga.version, Object.keys(all.body.leagues)], [2, ["bundesliga"]]);
  assert.equal((await call(c.wipe, { query: {} })).code, 400, "no confirm, no wipe");
  const wiped = await call(c.wipe, { query: { confirm: "yes" } });
  assert.deepEqual([wiped.code, wiped.body.weeksDeleted, wiped.body.talliesDeleted, Week.docs.length, Tally.docs.length], [200, 2, 1, 0, 0]);
});

test("odds: weeks are stored per cycle, a cycle completes only when every round is in, and a new cycle replaces the old one", async () => {
  const OddsWeek = fakeModel(["league", "cycleId", "week"]);
  const OddsCycle = fakeModel(["league", "cycleId"]);
  let tick = 0;
  const c = createOddsController({ OddsWeek, OddsCycle, now: () => new Date(2026, 11, 4, 10, tick++) });
  const week = (n) => ({ week: n, fixtures: nine((i) => ({ home: `H${i}`, away: `A${i}`, odds: { HTFT: { "1/X": 13 + n, "2/X": 14 + n } } })) });
  assert.equal((await call(c.postWeeks, { body: { league: "bundesliga", cycleId: "c1", weeks: [week(1), week(2)] } })).code, 200);
  assert.equal((await call(c.postComplete, { body: { league: "bundesliga", cycleId: "c1", weeks: [1, 2, 3] } })).code, 409, "round 3 is not stored yet");
  const done = await call(c.postComplete, { body: { league: "bundesliga", cycleId: "c1", weeks: [1, 2], percentiles: { BVB: { HTFT_1X: 30 } } } });
  assert.equal(done.code, 200);
  assert.deepEqual((await call(c.getPercentiles, {})).body.leagues.bundesliga.percentiles, { BVB: { HTFT_1X: 30 } });
  const latest = await call(c.getLatest, { query: { league: "bundesliga" } });
  assert.deepEqual([latest.body.cycleId, latest.body.weeks.length], ["c1", 2]);
  assert.equal((await call(c.getLatest, { query: { league: "bundesliga", have: "c1" } })).body.unchanged, true);
  assert.equal((await call(c.getLatest, { query: { league: "epl" } })).code, 400);
  await call(c.postWeeks, { body: { league: "bundesliga", cycleId: "c2", weeks: [week(1)] } });
  await call(c.postComplete, { body: { league: "bundesliga", cycleId: "c2", weeks: [1], percentiles: { BVB: { HTFT_1X: 40 } } } });
  assert.equal(OddsWeek.docs.every((doc) => doc.cycleId === "c2"), true, "the old cycle is gone");
  assert.equal((await call(c.getPercentiles, {})).body.leagues.bundesliga.percentiles.BVB.HTFT_1X, 40);
});

test("the key: BUNDESLIGA_SYNC_KEY first, LALIGA_SYNC_KEY as the fallback, never open when neither is set", () => {
  const saved = { b: process.env.BUNDESLIGA_SYNC_KEY, l: process.env.LALIGA_SYNC_KEY };
  const run = (header) => { let out = null; const res = { status(code) { out = { code }; return this; }, json() { return this; } }; requireBundesligaKey({ get: () => header }, res, () => { out = { code: "next" }; }); return out.code; };
  try {
    delete process.env.BUNDESLIGA_SYNC_KEY; delete process.env.LALIGA_SYNC_KEY;
    assert.equal(run("anything"), 503);
    process.env.LALIGA_SYNC_KEY = "old-key";
    assert.equal(run("old-key"), "next");
    process.env.BUNDESLIGA_SYNC_KEY = "new-key";
    assert.equal(run("old-key"), 401, "once the Bundesliga key is set, it is the one that counts");
    assert.equal(run("new-key"), "next");
    assert.equal(run(undefined), 401);
  } finally {
    if (saved.b === undefined) delete process.env.BUNDESLIGA_SYNC_KEY; else process.env.BUNDESLIGA_SYNC_KEY = saved.b;
    if (saved.l === undefined) delete process.env.LALIGA_SYNC_KEY; else process.env.LALIGA_SYNC_KEY = saved.l;
  }
});
