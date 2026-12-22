// The BUNDESLIGA section's own collections (Catalogue C records results, Catalogue D collects odds). Nothing here is shared with the
// /betking section: other models, other collection names, so wiping or changing one can never touch the other.
//   BundesligaResultWeek  one document per league id (the season marker) + week: every match's half-time and full-time score
//   BundesligaTally       one document: the running tally Catalogue C carries between runs
//   BundesligaOddsWeek    one document per cycle + week: the HT/FT odds of every fixture
//   BundesligaOddsCycle   one document per odds cycle (a season of odds): status, weeks, and the small percentile table Catalogue C downloads
const mongoose = require("mongoose");

const resultWeekSchema = new mongoose.Schema(
  {
    league: { type: String, required: true },
    leagueId: { type: String, required: true },
    week: { type: Number, required: true },
    matches: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true, minimize: false, collection: "bundesliga_result_weeks" }
);
resultWeekSchema.index({ league: 1, leagueId: 1, week: 1 }, { unique: true });

const tallySchema = new mongoose.Schema(
  {
    league: { type: String, required: true, unique: true },
    version: { type: Number, required: true, default: 1 },
    tally: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false, collection: "bundesliga_tallies" }
);

const oddsWeekSchema = new mongoose.Schema(
  {
    league: { type: String, required: true },
    cycleId: { type: String, required: true },
    week: { type: Number, required: true },
    fixtures: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true, minimize: false, collection: "bundesliga_odds_weeks" }
);
oddsWeekSchema.index({ league: 1, cycleId: 1, week: 1 }, { unique: true });

const oddsCycleSchema = new mongoose.Schema(
  {
    league: { type: String, required: true },
    cycleId: { type: String, required: true },
    status: { type: String, enum: ["collecting", "complete"], default: "collecting" },
    weeks: { type: [Number], default: [] },
    missing: { type: [Number], default: [] },
    partial: { type: Boolean, default: false },
    completedAt: { type: Date },
    table: { type: mongoose.Schema.Types.Mixed },
    percentiles: { type: mongoose.Schema.Types.Mixed },   // { TEAM: { OPTION_ID: percentile } }
  },
  { timestamps: true, minimize: false, collection: "bundesliga_odds_cycles" }
);
oddsCycleSchema.index({ league: 1, cycleId: 1 }, { unique: true });
oddsCycleSchema.index({ league: 1, status: 1, completedAt: -1 });

module.exports = {
  BundesligaResultWeek: mongoose.models.BundesligaResultWeek || mongoose.model("BundesligaResultWeek", resultWeekSchema),
  BundesligaTally: mongoose.models.BundesligaTally || mongoose.model("BundesligaTally", tallySchema),
  BundesligaOddsWeek: mongoose.models.BundesligaOddsWeek || mongoose.model("BundesligaOddsWeek", oddsWeekSchema),
  BundesligaOddsCycle: mongoose.models.BundesligaOddsCycle || mongoose.model("BundesligaOddsCycle", oddsCycleSchema),
};
