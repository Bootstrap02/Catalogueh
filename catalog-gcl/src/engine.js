// The Compliments maths, exactly as on the "Cremonense" tab.
const TARGET = 20, MIN = 10;
const fresh = () => ({ gg: 0, o25: 0, o15: 0, add: 0 });          // the one shared pot set
const up = (x) => Math.max(MIN, Math.ceil(+x.toFixed(9)));

// odds: { gg, o25, o15, win }
function stakes(p, odds, extra = 0) {
  const gg = up((TARGET + p.gg + p.add + extra) / odds.gg);
  const o25 = up((p.gg + gg) / odds.o25);
  const o15 = up((p.o25 + o25) / odds.o15);
  const win = up((p.o15 + o15) / (odds.win - 1));
  return { gg, o25, o15, win };
}

// result: 'GG' | 'O2.5' | 'O1.5' | 'Win' | 'None'
function settle(p, odds, s, result, extra = 0) {
  const level = ['None', 'Win', 'O1.5', 'O2.5', 'GG'].indexOf(result);
  if (level < 0) throw new Error(`unknown result ${result}`);
  const back = (level >= 4 ? s.gg * odds.gg : 0) + (level >= 3 ? s.o25 * odds.o25 : 0)
    + (level >= 2 ? s.o15 * odds.o15 : 0) + (level >= 1 ? s.win * odds.win : 0);
  return {
    back,
    cost: s.gg + s.o25 + s.o15 + s.win,
    pots: {
      gg: level >= 3 ? 0 : p.gg + s.gg,
      o25: level >= 2 ? 0 : p.o25 + s.o25,
      o15: level === 0 ? p.o15 + s.o15 : 0,
      add: level === 4 ? 0 : p.add + extra + (level === 0 ? s.win : 0),
    },
  };
}

function resultOf(isHome, ft) {
  const [mine, theirs] = isHome ? [ft.home, ft.away] : [ft.away, ft.home];
  if (mine <= theirs) return 'None';
  if (theirs > 0) return 'GG';
  return mine >= 3 ? 'O2.5' : mine === 2 ? 'O1.5' : 'Win';
}
module.exports = { fresh, stakes, settle, resultOf, TARGET, MIN };
