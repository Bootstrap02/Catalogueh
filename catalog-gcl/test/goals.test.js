const test = require('node:test');
const assert = require('node:assert');
const g = require('../src/goals');
const { settle, fresh } = require('../src/engine');
test('lowest Over 2.5 under 1.60 means no bet', () => {
  assert.strictEqual(g.pickLowest({ 'A-B': 1.45, 'C-D': 1.9, 'E-F': 1.6 }), null);
  assert.strictEqual(g.pickLowest({ 'C-D': 1.9, 'E-F': 1.6 }), 'E-F');
  assert.strictEqual(g.pickLowest({ 'A-B': 1.45 }), null);
});
test('Over/Under text, both layouts; a misread is refused', () => {
  const want = { o15: 1.22, o25: 1.75, o35: 2.9, o45: 5.5 };
  assert.deepStrictEqual(g.parseOverUnder('Over 1.5 1.22 Under 1.5 3.80 Over 2.5 1.75 Under 2.5 1.95 Over 3.5 2.90 x Over 4.5 5.50'), want);
  assert.deepStrictEqual(g.parseOverUnder('Over Under\n1.5 1.22 3.80\n2.5 1.75 1.95\n3.5 2.90 1.35\n4.5 5.50 1.10'), want);
  assert.strictEqual(g.parseOverUnder('Over 1.5 3.00 Over 2.5 1.75 Over 3.5 2.90 Over 4.5 5.50'), null);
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
