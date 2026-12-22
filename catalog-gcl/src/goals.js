// Over-goals sequence: Over 1.5 -> 2.5 -> 3.5 -> 4.5 (total goals). No league table needed. Simulation only.
const { stakes } = require('./engine');
const MIN_OVER25 = 1.6;
// true: matches under 1.60 are passed over and the lowest of the rest is played.
// false: if the lowest match of all is under 1.60, nothing is placed that week.
const TAKE_NEXT = false;

// over25: { 'BMU-HSV': 1.72, ... } -> the match id to play, or null
function pickLowest(over25) {
  const list = Object.entries(over25).filter(([, odd]) => odd > 1).sort((a, b) => a[1] - b[1]);
  const found = TAKE_NEXT ? list.find(([, odd]) => odd >= MIN_OVER25) : list[0];
  return found && found[1] >= MIN_OVER25 ? found[0] : null;
}

// Accepts "Over 1.5  1.22" pairs, or table lines "1.5  1.22  3.80" (line, over, under).
function parseOverUnder(text) {
  const flat = String(text).replace(/\s+/g, ' ');
  const out = {};
  for (const [key, line] of [['o15', '1'], ['o25', '2'], ['o35', '3'], ['o45', '4']]) {
    const m = new RegExp(`(?:\\bOver|\\bOv\\.?|\\bO)\\s*\\(?${line}\\.5\\)?\\s+(\\d+\\.\\d{2})`, 'i').exec(flat)
      || new RegExp(`(?:^| )${line}\\.5 (\\d+\\.\\d{2}) \\d+\\.\\d{2}`).exec(flat);
    if (!m) return null;
    out[key] = Number(m[1]);
  }
  // higher lines must pay more; anything else means the page was misread
  return out.o15 > 1 && out.o15 < out.o25 && out.o25 < out.o35 && out.o35 < out.o45 ? out : null;
}

// Same ladder maths as the main sequence: 4.5 takes GG's place, 3.5 O2.5's, 2.5 O1.5's, 1.5 Win's.
const asLegs = (o) => ({ gg: o.o45, o25: o.o35, o15: o.o25, win: o.o15 });
const goalStakes = (pots, o) => stakes(pots, asLegs(o));
const goalResult = (total) => (total >= 5 ? 'GG' : total === 4 ? 'O2.5' : total === 3 ? 'O1.5' : total === 2 ? 'Win' : 'None');
const NAMES = { GG: 'Over 4.5', 'O2.5': 'Over 3.5', 'O1.5': 'Over 2.5', Win: 'Over 1.5', None: 'lost' };

// Returns a bet (not yet charged) or null. Never throws, so the main sequence is not affected.
async function goalBet(site, round, pots, log) {
  if (!site.over25) return null;
  try {
    const over25 = await site.over25(round);
    const key = pickLowest(over25);
    if (!key) { log(`  [OVER] skipped: no match to play (lowest Over 2.5 = ${Math.min(...Object.values(over25))})`); return null; }
    const [home, away] = key.split('-');
    const odds = await site.overLines(round, { home, away });
    const s = goalStakes(pots, odds);
    return { lane: 'OVER', goals: true, home, away, odds: asLegs(odds), stakes: s, over25: over25[key] };
  } catch (error) {
    log(`  [OVER] skipped: ${error.message.split('\n')[0]}`);
    return null;
  }
}
module.exports = { pickLowest, parseOverUnder, goalStakes, goalResult, goalBet, NAMES, MIN_OVER25 };
