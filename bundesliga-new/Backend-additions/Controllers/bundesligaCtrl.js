// BUNDESLIGA section of the backend (mounted at /bundesliga). It serves two separate programs and nothing else:
//   Catalogue C  the results recorder   GET /bundesliga/results, POST /bundesliga/results/weeks, PUT /bundesliga/results/tally/bundesliga,
//                                       DELETE /bundesliga/results?confirm=yes (the morning wipe)
//   Catalogue D  the odds collector     POST /bundesliga/odds/weeks, POST /bundesliga/odds/complete, GET /bundesliga/odds/latest,
//                                       GET /bundesliga/odds/percentiles
//   alerts                              POST /bundesliga/signal, /lifecycle, /notice (the existing /betking alert handlers are reused as they are)
//   GET /bundesliga/wake                wakes a sleeping server (no key, returns nothing private)
// It has its own models and collections (Models/bundesligaModel.js), its own league list and its own key. It never reads or writes
// anything of the /betking section, and the /betking section never sees this one.
// KEY: every route except /wake needs the x-sync-key header. The key is BUNDESLIGA_SYNC_KEY; if that is not set, LALIGA_SYNC_KEY is
// used (so the section works the day it is deployed); if neither is set the routes answer 503, they are never open.
const crypto = require("crypto");

const LEAGUES = ["bundesliga"];
const WEEKS = 34;            // rounds in a season
const MATCHES_PER_ROUND = 9; // 18 teams
const MAX_WEEKS_PER_UPLOAD = 40;
const MAX_TALLY_BYTES = 400 * 1024;
const KEY_HEADER = "x-sync-key";

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isScore = (value) => Array.isArray(value) && value.length === 2 && value.every((n) => Number.isInteger(n) && n >= 0 && n <= 30);

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function requireBundesligaKey(req, res, next) {
  const expected = process.env.BUNDESLIGA_SYNC_KEY || process.env.LALIGA_SYNC_KEY;
  if (!expected) return res.status(503).json({ message: "BUNDESLIGA_SYNC_KEY is not set on the server; this section needs it." });
  const given = req.get ? req.get(KEY_HEADER) : (req.headers || {})[KEY_HEADER];
  if (!given || !safeEqual(given, expected)) return res.status(401).json({ message: "Wrong or missing sync key." });
  return next();
}

// ---- results (Catalogue C) --------------------------------------------------------------------------------------
function validateResultWeeks(body) {
  const problems = [];
  if (!isObject(body)) return ["body must be an object"];
  if (!LEAGUES.includes(body.league)) problems.push(`league must be one of ${LEAGUES.join(", ")}`);
  if (!Array.isArray(body.weeks) || body.weeks.length === 0 || body.weeks.length > MAX_WEEKS_PER_UPLOAD) {
    problems.push(`weeks must be a list of 1 to ${MAX_WEEKS_PER_UPLOAD} rounds`);
    return problems;
  }
  body.weeks.forEach((item, index) => {
    if (!isObject(item) || !Number.isInteger(item.week) || item.week < 1 || item.week > WEEKS) { problems.push(`weeks[${index}].week must be a whole number from 1 to ${WEEKS}`); return; }
    if (item.leagueId === undefined || item.leagueId === null || !String(item.leagueId).trim()) { problems.push(`weeks[${index}].leagueId is required`); return; }
    if (!Array.isArray(item.matches) || item.matches.length === 0 || item.matches.length > MATCHES_PER_ROUND) { problems.push(`weeks[${index}].matches must be a list of 1 to ${MATCHES_PER_ROUND} matches`); return; }
    item.matches.forEach((match, i) => {
      if (!isObject(match) || typeof match.home !== "string" || typeof match.away !== "string" || !isScore(match.ht) || !isScore(match.ft)) problems.push(`weeks[${index}].matches[${i}] needs home, away, ht [h,a] and ft [h,a]`);
    });
  });
  return problems;
}

function createResultsController({ Week, Tally }) {
  async function getAll(req, res) {
    const rows = await Tally.find({}).lean();
    const leagues = {};
    for (const row of rows) leagues[row.league] = { version: row.version, tally: row.tally };
    return res.status(200).json({ ok: true, leagues });
  }

  async function postWeeks(req, res) {
    const problems = validateResultWeeks(req.body);
    if (problems.length) return res.status(400).json({ message: "That is not a valid results upload.", problems: problems.slice(0, 10) });
    const { league, weeks } = req.body;
    for (const item of weeks) {
      await Week.updateOne(
        { league, leagueId: String(item.leagueId), week: item.week },
        { $set: { matches: item.matches.map((m) => ({ home: m.home, away: m.away, ht: m.ht, ft: m.ft })) } },
        { upsert: true }
      );
    }
    return res.status(200).json({ ok: true, stored: weeks.length });
  }

  async function putTally(req, res) {
    const league = String(req.params?.league || "");
    if (!LEAGUES.includes(league)) return res.status(400).json({ message: `league must be one of ${LEAGUES.join(", ")}` });
    const body = req.body;
    if (!isObject(body) || !isObject(body.tally) || !isObject(body.tally.teams)) return res.status(400).json({ message: "tally (with teams) is required." });
    if (!Number.isInteger(body.baseVersion) || body.baseVersion < 0) return res.status(400).json({ message: "baseVersion (the version you downloaded, 0 for none) is required." });
    if (Buffer.byteLength(JSON.stringify(body.tally)) > MAX_TALLY_BYTES) return res.status(413).json({ message: "That tally is too big." });
    const current = await Tally.findOne({ league }).lean();
    const version = current ? current.version : 0;
    if (body.baseVersion !== version) return res.status(409).json({ message: "The backend has a newer tally than the one this run started from.", version });
    if (!current) {
      try { await Tally.create({ league, version: 1, tally: body.tally }); } catch (error) { return res.status(409).json({ message: "Another run saved first.", version: 1 }); }
      return res.status(200).json({ ok: true, version: 1 });
    }
    const result = await Tally.updateOne({ league, version }, { $set: { tally: body.tally, version: version + 1 } });
    if (!(result.matchedCount || result.n)) return res.status(409).json({ message: "Another run saved first." });
    return res.status(200).json({ ok: true, version: version + 1 });
  }

  // the morning wipe: ONLY the Bundesliga results and tally (the odds and the /betking section are never touched)
  async function wipe(req, res) {
    if (String(req.query?.confirm || "") !== "yes") return res.status(400).json({ message: "This deletes every stored Bundesliga result and tally. Add ?confirm=yes to do it." });
    const weeks = await Week.deleteMany({});
    const tallies = await Tally.deleteMany({});
    return res.status(200).json({ ok: true, weeksDeleted: weeks.deletedCount ?? 0, talliesDeleted: tallies.deletedCount ?? 0 });
  }

  return { getAll, postWeeks, putTally, wipe };
}

// ---- odds (Catalogue D) -----------------------------------------------------------------------------------------
function validateOddsWeeks(body) {
  const problems = [];
  if (!isObject(body)) return ["body must be an object"];
  if (!LEAGUES.includes(body.league)) problems.push(`league must be one of ${LEAGUES.join(", ")}`);
  if (typeof body.cycleId !== "string" || !body.cycleId.trim()) problems.push("cycleId is required");
  if (!Array.isArray(body.weeks) || body.weeks.length === 0 || body.weeks.length > MAX_WEEKS_PER_UPLOAD) problems.push(`weeks must be a list of 1 to ${MAX_WEEKS_PER_UPLOAD} rounds`);
  else {
    body.weeks.forEach((item, index) => {
      if (!isObject(item) || !Number.isInteger(item.week) || item.week < 1 || item.week > WEEKS) { problems.push(`weeks[${index}].week must be a whole number from 1 to ${WEEKS}`); return; }
      if (!Array.isArray(item.fixtures) || item.fixtures.length === 0 || item.fixtures.length > MATCHES_PER_ROUND) { problems.push(`weeks[${index}].fixtures must be a list of 1 to ${MATCHES_PER_ROUND} fixtures`); return; }
      item.fixtures.forEach((fixture, i) => {
        if (!isObject(fixture) || typeof fixture.home !== "string" || typeof fixture.away !== "string" || !isObject(fixture.odds)) problems.push(`weeks[${index}].fixtures[${i}] needs home, away and odds`);
      });
    });
  }
  return problems;
}

function createOddsController({ OddsWeek, OddsCycle, now = () => new Date() }) {
  async function postWeeks(req, res) {
    const problems = validateOddsWeeks(req.body);
    if (problems.length) return res.status(400).json({ message: "That is not a valid odds upload.", problems: problems.slice(0, 10) });
    const { league, cycleId, weeks } = req.body;
    for (const item of weeks) {
      await OddsWeek.updateOne({ league, cycleId, week: item.week }, { $set: { fixtures: item.fixtures } }, { upsert: true });
    }
    await OddsCycle.updateOne({ league, cycleId }, { $setOnInsert: { status: "collecting" }, $addToSet: { weeks: { $each: weeks.map((item) => item.week) } } }, { upsert: true });
    return res.status(200).json({ ok: true, stored: weeks.map((item) => item.week) });
  }

  async function postComplete(req, res) {
    const body = req.body || {};
    if (!LEAGUES.includes(body.league) || typeof body.cycleId !== "string" || !Array.isArray(body.weeks)) {
      return res.status(400).json({ message: "league, cycleId and weeks are required." });
    }
    const { league, cycleId } = body;
    const stored = await OddsWeek.find({ league, cycleId }).lean();
    const have = new Set(stored.map((doc) => doc.week));
    const lacking = body.weeks.filter((week) => !have.has(week));
    if (lacking.length) return res.status(409).json({ message: "Not every round is stored yet.", lacking });
    await OddsCycle.updateOne(
      { league, cycleId },
      { $set: { status: "complete", weeks: [...body.weeks].sort((a, b) => a - b), missing: Array.isArray(body.missing) ? body.missing : [], partial: Boolean(body.partial), completedAt: now(), ...(isObject(body.table) ? { table: body.table } : {}), ...(isObject(body.percentiles) ? { percentiles: body.percentiles } : {}) } },
      { upsert: true }
    );
    // only the newest complete cycle is kept (the new one overwrites the old)
    const all = await OddsCycle.find({ league }).lean();
    for (const old of all) {
      if (old.cycleId === cycleId) continue;
      await OddsWeek.deleteMany({ league, cycleId: old.cycleId });
      await OddsCycle.deleteMany({ league, cycleId: old.cycleId });
    }
    return res.status(200).json({ ok: true, cycleId, weeks: body.weeks.length });
  }

  async function getLatest(req, res) {
    const league = String(req.query?.league || "");
    if (!LEAGUES.includes(league)) return res.status(400).json({ message: `league must be one of ${LEAGUES.join(", ")}` });
    const cycle = await OddsCycle.findOne({ league, status: "complete" }).sort({ completedAt: -1 }).lean();
    if (!cycle) return res.status(200).json({ ok: true, none: true });
    if (req.query?.have && String(req.query.have) === cycle.cycleId) return res.status(200).json({ ok: true, unchanged: true, cycleId: cycle.cycleId });
    const stored = await OddsWeek.find({ league, cycleId: cycle.cycleId }).lean();
    const weeks = stored.map((doc) => ({ week: doc.week, fixtures: doc.fixtures })).sort((a, b) => a.week - b.week);
    return res.status(200).json({ ok: true, league, cycleId: cycle.cycleId, partial: Boolean(cycle.partial), missing: cycle.missing || [], completedAt: cycle.completedAt, table: cycle.table || null, weeks });
  }

  // the compact hand-over for Catalogue C: { bundesliga: { cycleId, completedAt, partial, percentiles: { TEAM: { HTFT_1X: percentile } } } }
  async function getPercentiles(req, res) {
    const leagues = {};
    for (const league of LEAGUES) {
      const cycle = await OddsCycle.findOne({ league, status: "complete" }).sort({ completedAt: -1 }).lean();
      if (cycle && cycle.percentiles) leagues[league] = { cycleId: cycle.cycleId, completedAt: cycle.completedAt, partial: Boolean(cycle.partial), percentiles: cycle.percentiles };
    }
    return res.status(200).json({ ok: true, leagues });
  }

  return { postWeeks, postComplete, getLatest, getPercentiles };
}

// ---- wake -----------------------------------------------------------------------------------------------------------
async function wake(req, res) {
  let database = "ok";
  try { await require("../Models/bundesligaModel").BundesligaTally.findOne({}).select("version").lean(); } catch (error) { database = "error"; }
  return res.status(200).json({ ok: true, awake: true, section: "bundesliga", database, at: new Date() });
}

// The handlers the route uses (the real models are loaded only when a request arrives).
const models = () => require("../Models/bundesligaModel");
const results = () => createResultsController({ Week: models().BundesligaResultWeek, Tally: models().BundesligaTally });
const odds = () => createOddsController({ OddsWeek: models().BundesligaOddsWeek, OddsCycle: models().BundesligaOddsCycle });

module.exports = {
  getAll: asyncHandler((req, res) => results().getAll(req, res)),
  postResultWeeks: asyncHandler((req, res) => results().postWeeks(req, res)),
  putTally: asyncHandler((req, res) => results().putTally(req, res)),
  wipe: asyncHandler((req, res) => results().wipe(req, res)),
  postOddsWeeks: asyncHandler((req, res) => odds().postWeeks(req, res)),
  postOddsComplete: asyncHandler((req, res) => odds().postComplete(req, res)),
  getLatest: asyncHandler((req, res) => odds().getLatest(req, res)),
  getPercentiles: asyncHandler((req, res) => odds().getPercentiles(req, res)),
  wake: asyncHandler(wake),
  requireBundesligaKey,
  createResultsController, createOddsController, validateResultWeeks, validateOddsWeeks, LEAGUES, WEEKS, MATCHES_PER_ROUND,
};
