// Over-goals sequence: Over 1.5 -> 2.5 -> 3.5 -> 4.5 (total goals). No league table needed. Simulation only.
const { stakes } = require('./engine');
const MIN_OVER25 = 1.5;
// true: matches under 1.50 are passed over and the lowest of the rest is played.
// false: if the lowest match of all is under 1.50, nothing is placed that week.
const TAKE_NEXT = false;

// over25: { 'BMU-HSV': 1.72, ... } -> the match id to play, or null
function pickLowest(over25) {
  const list = Object.entries(over25).filter(([, odd]) => odd > 1).sort((a, b) => a[1] - b[1]);
  const found = TAKE_NEXT ? list.find(([, odd]) => odd >= MIN_OVER25) : list[0];
  return found && found[1] >= MIN_OVER25 ? found[0] : null;
}

// Same ladder maths as the main sequence: 4.5 takes GG's place, 3.5 O2.5's, 2.5 O1.5's, 1.5 Win's.
const asLegs = (o) => ({ gg: o.o45, o25: o.o35, o15: o.o25, win: o.o15 });
const goalStakes = (pots, o) => stakes(pots, asLegs(o));
const goalResult = (total) => (total >= 5 ? 'GG' : total === 4 ? 'O2.5' : total === 3 ? 'O1.5' : total === 2 ? 'Win' : 'None');
const NAMES = { GG: 'Over 4.5', 'O2.5': 'Over 3.5', 'O1.5': 'Over 2.5', Win: 'Over 1.5', None: 'lost' };

// Returns a bet (not yet charged) or null. Never throws, so the main sequence is not affected.
async function goalBet(site, round, pots, log) {
  if (!site.overLine) return null;
  try {
    await site.openOverUnder();
    const over25 = await site.overLine(round, '2.5');
    const key = pickLowest(over25);
    if (!key) { log(`  [OVER] skipped: lowest Over 2.5 is ${Math.min(...Object.values(over25))}, under ${MIN_OVER25}`); return null; }
    const [home, away] = key.split('-');
    const odds = { o25: over25[key] };
    for (const [name, line] of [['o15', '1.5'], ['o35', '3.5'], ['o45', '4.5']]) odds[name] = (await site.overLine(round, line))[key];
    if (!(odds.o15 > 1 && odds.o15 < odds.o25 && odds.o25 < odds.o35 && odds.o35 < odds.o45)) throw new Error(`odds look wrong: ${JSON.stringify(odds)}`);
    return { lane: 'OVER', goals: true, home, away, odds: asLegs(odds), stakes: goalStakes(pots, odds), over25: odds.o25 };
  } catch (error) {
    log(`  [OVER] skipped: ${error.message.split('\n')[0]}`);
    return null;
  }
}
module.exports = { pickLowest, goalStakes, goalResult, goalBet, NAMES, MIN_OVER25 };
