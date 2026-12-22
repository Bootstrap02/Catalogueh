const test = require('node:test');
const assert = require('node:assert');
const g = require('../src/goals');
const { settle, fresh } = require('../src/engine');
test('lowest Over 2.5 under 1.50 means no bet', () => {
  assert.strictEqual(g.pickLowest({ 'A-B': 1.45, 'C-D': 1.9, 'E-F': 1.55 }), null);
  assert.strictEqual(g.pickLowest({ 'C-D': 1.9, 'E-F': 1.55 }), 'E-F');
  assert.strictEqual(g.pickLowest({ 'A-B': 1.45 }), null);
});
test('live screen: scores and full time', () => {
  const { parseLive } = require('../src/page/live');
  const screen = (t) => `Week 24 Week 25\n${t}\nBMU\n4 - 1\nELV\nAll Fixtures this round\nBVB\n5 - 1\nRBL\n'56, '34\nBMU\n4 - 1\nELV`;
  const bets = [{ home: 'BMU', away: 'ELV' }];
  assert.strictEqual(parseLive(screen("78'"), bets).fullTime, false);
  assert.deepStrictEqual(parseLive(screen('FT'), bets), { rows: [{ home: 'BMU', away: 'ELV', ft: [4, 1] }], fullTime: true });
  assert.strictEqual(parseLive('Week 25 KOE - BMU', bets), null);
});
test('a lost week is carried, 5 goals clears every pot', () => {
  const odds = { o15: 1.22, o25: 1.75, o35: 2.9, o45: 5.5 };
  const legs = { gg: 5.5, o25: 2.9, o15: 1.75, win: 1.22 };
  const s = g.goalStakes(fresh(), odds);
  const lost = settle(fresh(), legs, s, g.goalResult(1));
  assert.ok(lost.pots.add > 0);
  const won = settle(lost.pots, legs, g.goalStakes(lost.pots, odds), g.goalResult(5));
  assert.deepStrictEqual(won.pots, fresh());
});
