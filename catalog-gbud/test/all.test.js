const test = require('node:test');
const assert = require('node:assert');
const { fresh, stakes, settle, resultOf } = require('../src/engine');
const { parseTable } = require('../src/site');
const { place, collect, pickTeams } = require('../src/turn');
const leagues = require('../src/leagues');

test('every recorded round gives the same stakes as the sheet', () => {
  let pots = fresh(); let profit = 0;
  for (const r of require('./sheet-rounds.json')) {
    const [gg, o25, o15, win] = r.odds;
    const s = stakes(pots, { gg, o25, o15, win });
    assert.deepStrictEqual(Object.values(s), r.stakes);
    const done = settle(pots, { gg, o25, o15, win }, s, r.result);
    pots = done.pots; profit += done.back - done.cost;
  }
  assert.strictEqual(Math.round(profit), 1431);
});
test('results and table', () => {
  assert.strictEqual(resultOf(false, { home: 0, away: 2 }), 'O1.5');
  assert.strictEqual(resultOf(true, { home: 2, away: 1 }), 'GG');
  const text = 'Team P W D L GF GA GD PTS 01 PSG 5 4 1 0 12 3 9 13 02 ARS 5 4 0 1 9 4 5 12 03 NEW 5 3 1 1 8 5 3 10';
  assert.deepStrictEqual(parseTable(text, 2).map((r) => `${r.rank}${r.team}${r.played}`), ['1PSG5', '2ARS5']);
});
const league = leagues[0];
const tools = (flags = {}) => ({ log: () => {}, save: () => {}, sleep: async () => {}, busy: () => {}, yieldTo: async () => {}, ...flags });
const fake = (home, away, table) => ({
  open: async () => {},
  upcoming: async () => ({ week: 12, name: 'Week 12', kickoff: Date.now() + 90000, matches: [{ home, away }] }),
  table: async () => table,
  winOdds: async () => ({ [`${home}-${away}`]: [4.2, 3.9, 1.52] }),
  marketOdds: async (r, m, category) => ({ [`${home}-${away}`]: category.includes('GG') ? { '1&GG': 2.8, '2&GG': 3.18 } : { '1&OV': 5, '2&OV': 2 } }),
  cards: async () => [{ week: 12, rows: [{ home, away, ft: [0, 2] }] }],
});
const newState = () => ({ start: 10000, balance: 10000, lowest: 10000, lanes: {}, pending: {}, rounds: {}, readSeconds: {} });

test('a full turn: 1st is bet, 2nd (Win&GG 2.8) is skipped, result settles the pot', async () => {
  const state = newState();
  const table = [{ rank: 1, team: 'ARS', played: 11 }, { rank: 2, team: 'BRE', played: 11 }];
  await place(fake('BRE', 'ARS', table), state, league, tools());
  assert.deepStrictEqual(state.pending[league.key].bets.map((b) => b.lane), ['1ST']);
  assert.ok(state.balance < 10000);
  await collect(fake('BRE', 'ARS', table), state, league, tools());
  assert.ok(state.lanes[league.key]['1ST'].pots.gg > 0);
  assert.strictEqual(state.rounds[league.key], 1);
});
test('a late table is waited for; defaults are used in weeks 1 and 2', async () => {
  let calls = 0;
  const site = { open: async () => {}, table: async () => (++calls < 3 ? [{ rank: 1, team: 'X', played: 10 }] : [{ rank: 1, team: 'ARS', played: 11 }, { rank: 2, team: 'PSG', played: 11 }]) };
  assert.deepStrictEqual(await pickTeams(site, league, { week: 12, matches: [] }, () => {}, async () => {}, Date.now() + 60000), { '1ST': 'ARS', '2ND': 'PSG' });
  assert.strictEqual(calls, 3);
  const codes = Object.values(league.defaults).flat();
  const w1 = { week: 1, matches: [{ home: codes[0], away: 'ZZZ' }, { home: league.defaults['2ND'][0], away: 'YYY' }] };
  const got = await pickTeams(null, league, w1, () => {}, async () => {}, 0);
  assert.deepStrictEqual(got, { '1ST': league.defaults['1ST'][0], '2ND': league.defaults['2ND'][0] });
});
