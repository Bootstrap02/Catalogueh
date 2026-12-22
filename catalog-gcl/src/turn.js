// One turn for ONE league: pick the leading team of the table, "place" (console only), wait for the results, update the pots.
// The two leagues run side by side, each with its own pots; they share the one balance.
const { fresh, stakes, settle, resultOf } = require('./engine');
const { goalBet, goalResult, NAMES } = require('./goals');
const N = (x) => `N${Math.round(x).toLocaleString('en-NG')}`;
const LANES = ['1ST'];                                       // only the team that leads the table
const lanesOf = (state, league) => (state.lanes[league.key] ||= {});
const laneOf = (state, league, name) => (lanesOf(state, league)[name] ||= { pots: fresh(), net: 0, played: 0 });
const id = (m) => `${m.home}-${m.away}`;

// weeks 1 and 2: the default teams. Later: the leader of a table that is up to date (the table can lag up to ~30 seconds).
async function pickTeams(site, league, round, log, sleep, deadline) {
  if (round.week <= 2) {
    const seen = new Set(round.matches.flatMap((m) => [m.home, m.away]));
    const out = {};
    for (const name of LANES) {
      out[name] = league.defaults[name].find((code) => seen.has(code));
      if (!out[name]) log(`  [${name}] default team not found (tried ${league.defaults[name].join('/')}). Teams seen: ${[...seen].join(' ')}`);
    }
    return out;
  }
  for (let attempt = 1; Date.now() < deadline; attempt++) {
    const rows = (await site.table()).filter((r) => r.rank <= LANES.length);
    if (rows.length === LANES.length && rows.every((r) => r.played === round.week - 1)) return Object.fromEntries(rows.map((r) => [LANES[r.rank - 1], r.team]));
    log(`  table is not current yet (${rows[0] ? `played ${rows[0].played}, need ${round.week - 1}` : 'not readable'}), trying again`);
    await sleep(2000);
    await site.open(league);
  }
  return null;
}

async function place(site, state, league, { log, save, sleep, busy, yieldTo }) {
  let round = await site.upcoming(league);
  const needed = Math.min(state.readSeconds[league.key] || 25, 30) + 5;
  if (round.kickoff - Date.now() < needed * 1000) {
    log(`  Week ${round.week} is too close to kick-off, waiting for the next one`);
    await sleep(round.kickoff - Date.now() + 5000);
    round = await site.upcoming(league);
  }
  log(`\n========== ${league.name}  Week ${round.week} ==========`);
  const began = Date.now();
  await yieldTo(round.kickoff - 20000);                      // the Bundesliga goes first; the Champions League waits only if it has time
  busy(true);
  try {
    // the Over sequence needs no table, so it is read first
    const over = await goalBet(site, round, laneOf(state, league, 'OVER').pots, log);
    if (over) await site.open(league);
    const teams = (await pickTeams(site, league, round, log, sleep, round.kickoff - 20000)) || {};
    if (!Object.keys(teams).length) log('  [1ST] skipped: no current table');

    const picks = {};
    for (const name of LANES) {
      if (!teams[name]) continue;
      const match = round.matches.find((m) => m.home === teams[name] || m.away === teams[name]);
      if (match) picks[name] = { team: teams[name], match, isHome: match.home === teams[name] };
      else log(`  [${name}] skipped: ${teams[name]} has no fixture`);
    }
    await site.open(league);                                 // back to a clean page
    const wins = await site.winOdds(round);
    const first = [...new Set(Object.values(picks).map((p) => p.match))];
    const ggs = first.length ? await site.marketOdds(round, first, '1X2 & GG/NG', ['1&GG', '2&GG']) : {};
    for (const [name, pick] of Object.entries(picks)) {
      pick.gg = ggs[id(pick.match)]?.[pick.isHome ? '1&GG' : '2&GG'];
      if (!pick.gg) { log(`  [${name}] skipped: no Win&GG odd for ${pick.team}`); delete picks[name]; }
      else if (pick.gg < 3) { log(`  [${name}] skipped: ${pick.team} Win&GG ${pick.gg} is below 3.00`); delete picks[name]; }
    }
    const matches = [...new Set(Object.values(picks).map((p) => p.match))];
    const combo = {};
    for (const line of matches.length ? ['1.5', '2.5'] : []) {
      combo[line] = await site.marketOdds(round, matches, `1X2 & O/U ${line}`, ['1 & Ov.', '2 & Ov.']);
    }
    state.readSeconds[league.key] = Math.ceil((Date.now() - began) / 1000);
    if (Date.now() >= round.kickoff) { save(); return log('  MISSED: kick-off passed while reading, nothing placed'); }

    const bets = [];
    if (over) {
      const s = over.stakes;
      const cost = s.gg + s.o25 + s.o15 + s.win;
      if (cost > state.balance) log(`  [OVER] skipped: needs ${N(cost)}, balance is ${N(state.balance)}`);
      else {
        state.balance -= cost;
        bets.push(over);
        log(`  [OVER] ${over.home}-${over.away}  O1.5 ${N(s.win)}@${over.odds.win} | O2.5 ${N(s.o15)}@${over.odds.o15} | O3.5 ${N(s.o25)}@${over.odds.o25} | O4.5 ${N(s.gg)}@${over.odds.gg} | total ${N(cost)}`);
      }
    }
    for (const name of LANES) {
      const pick = picks[name];
      if (!pick) continue;
      const side = pick.isHome ? '1&OV' : '2&OV';
      const odds = { gg: pick.gg, o15: combo['1.5'][id(pick.match)]?.[side], o25: combo['2.5'][id(pick.match)]?.[side], win: wins[id(pick.match)]?.[pick.isHome ? 0 : 2] };
      if (!odds.o15 || !odds.o25 || !odds.win) { log(`  [${name}] skipped: an odd was not read for ${pick.team}`); continue; }
      const s = stakes(laneOf(state, league, name).pots, odds);
      const cost = s.gg + s.o25 + s.o15 + s.win;
      if (cost > state.balance) { log(`  [${name}] skipped: needs ${N(cost)}, balance is ${N(state.balance)}`); continue; }
      state.balance -= cost;
      bets.push({ lane: name, home: pick.match.home, away: pick.match.away, isHome: pick.isHome, odds, stakes: s });
      log(`  [${name}] ${pick.team} (${id(pick.match)})  GG ${N(s.gg)}@${odds.gg} | O2.5 ${N(s.o25)}@${odds.o25} | O1.5 ${N(s.o15)}@${odds.o15} | Win ${N(s.win)}@${odds.win} | total ${N(cost)}`);
    }
    state.lowest = Math.min(state.lowest, state.balance);
    if (bets.length) state.pending[league.key] = { week: round.week, kickoff: round.kickoff, bets };
    else log('  nothing placed this week');
    save();
    return null;
  } finally { busy(false); }
}

async function collect(site, state, league, { log, save, sleep, busy, yieldTo }) {
  const { week, kickoff, bets } = state.pending[league.key];
  const seen = site.watch ? await site.watch(bets, kickoff) : null;   // no clicking
  if (!seen) await sleep(kickoff + 20000 - Date.now());
  const giveUp = Date.now() + 240000;
  for (let attempt = 1; attempt === 1 || (Date.now() < giveUp && attempt < 80); attempt++) {
    await yieldTo(Date.now() + 6000);
    busy(true);
    let card;
    try {
      if (attempt % 5 === 1 && !seen) await site.open(league);
      card = seen || (await site.cards(league, week)).find((c) => c.week === week);
    } finally { busy(false); }
    const rows = bets.map((b) => card?.rows.find((r) => r.home === b.home && r.away === b.away));
    if (rows.every(Boolean)) {
      log(`  ---------- results, Week ${week} (read ${Math.round((Date.now() - kickoff) / 1000)}s after kick-off) ----------`);
      const before = state.balance + bets.reduce((t, b) => t + b.stakes.gg + b.stakes.o25 + b.stakes.o15 + b.stakes.win, 0);
      bets.forEach((bet, i) => {
        const lane = laneOf(state, league, bet.lane);
        const result = bet.goals ? goalResult(rows[i].ft[0] + rows[i].ft[1]) : resultOf(bet.isHome, { home: rows[i].ft[0], away: rows[i].ft[1] });
        const done = settle(lane.pots, bet.odds, bet.stakes, result);
        lane.pots = done.pots;
        lane.net += done.back - done.cost;
        lane.played += 1;
        state.balance += done.back;
        log(`  [${bet.lane}] ${bet.home} ${rows[i].ft[0]}-${rows[i].ft[1]} ${bet.away} => ${bet.goals ? NAMES[result] : result}  returned ${N(done.back)}`);
      });
      for (const name of [...LANES, 'OVER']) {
        const g = lanesOf(state, league)[name];
        if (g) log(`  ${name} profit ${N(g.net).padStart(8)} | bets ${g.played} | pot ${N(g.pots.gg)}/${N(g.pots.o25)}/${N(g.pots.o15)}/${N(g.pots.add)}`);
      }
      state.rounds[league.key] = (state.rounds[league.key] || 0) + 1;
      delete state.pending[league.key];
      save();
      const change = state.balance - before;
      log(`  BALANCE \x1b[92m${N(state.balance)}\x1b[0m  (this round ${change < 0 ? '-' : '+'}${N(Math.abs(change))})  profit ${N(state.balance - state.start)}  lowest ${N(state.lowest)}  rounds BUN ${state.rounds.bundesliga || 0} / CL ${state.rounds.champions || 0}`);
      return true;
    }
    if (attempt % 5 === 1) log('  result not up yet');
    await sleep(2000);
  }
  return false;
}
module.exports = { place, collect, pickTeams, LANES };
