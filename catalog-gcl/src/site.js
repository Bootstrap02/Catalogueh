// Read-only BetKing reader: switches league tabs, reads rounds, odds, standings and results. No bet-slip code.
const reader = require('./page/laLigaReader');
const { createMarketReader } = require('./page/marketReader');
const { createResultsWindow } = require('./page/resultsWindow');

const { watchRound } = require('./page/live');
const timer = (t) => { const m = /(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
const key = (label) => label.toUpperCase().replace(/[\s.]/g, '');

// "01 ARS 35 22 6 7 67 30 37 72 02 BOU ..." -> [{ rank: 1, team: 'ARS', played: 35 }, ...] for the first rows
function parseTable(text, rows = 1) {
  const flat = String(text).replace(/\s+/g, ' ');
  const out = [];
  for (let rank = 1; rank <= rows; rank++) {
    const m = new RegExp(`(?:^| )0?${rank} ([A-Z]{2,4}) (\\d{1,2})(?: [+-]?\\d+){7}`).exec(flat);
    if (m) out.push({ rank, team: m[1], played: +m[2] });
  }
  return out;
}

function createSite({ page, url, log }) {
  const market = createMarketReader({ page, config: {} });
  const results = createResultsWindow({ page, log, listUrl: url });

  // Is THIS league's round on screen, with odds? (its default team must be listed)
  async function showing(league) {
    const known = league.fallback ? [league.fallback] : Object.values(league.defaults).flat();
    const [round] = await reader.readRounds(page).catch(() => []);
    return !!round && timer(round.timer) !== null
      && round.matches.some((m) => known.includes(m.home.toUpperCase()) || known.includes(m.away.toUpperCase()));
  }

  async function clickTab(tab) {
    try { await tab.click({ timeout: 4000 }); return; } catch (error) { await market.clearOverlays().catch(() => {}); }
    const box = await tab.boundingBox().catch(() => null);
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }

  // Never returns while another league is still on screen.
  async function open(league) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      const tabs = page.locator('[data-testid^="league-switcher-tab-"]');
      await tabs.first().waitFor({ timeout: 20000 });
      await market.clearOverlays().catch(() => {});
      for (let click = 1; click <= 3; click++) {
        await clickTab(tabs.nth(league.tabIndex));
        for (let i = 0; i < 16; i++) {
          if (await showing(league)) return;
          await page.waitForTimeout(250);
        }
      }
    }
    throw new Error(`the page would not switch to ${league.name}`);
  }

  const chip = (line) => page.getByText(new RegExp(`^\\s*O\\/U\\s*${line.replace('.', '\\.')}\\s*$`, 'i')).first();
  let lastRead = '';

  // More Markets > Over/Under. The "O/U 1.5" button only exists inside that category.
  async function openOverUnder() {
    lastRead = '';
    if (await chip('1.5').isVisible().catch(() => false)) return;
    const toggle = page.getByText(/^\s*(More|Close)\s+Markets\s*$/i).first();
    if (/more/i.test(await toggle.innerText({ timeout: 5000 }))) await toggle.click({ timeout: 4000 });
    await page.getByText(/^\s*Over\/Under\s*$/i).first().click({ timeout: 4000 });
    await chip('1.5').waitFor({ timeout: 6000 });
  }

  // The "Ov." odd of every fixture for one line ('1.5', '2.5', '3.5' or '4.5')
  async function overLine(round, line) {
    await chip(line).click({ timeout: 4000 });
    let previous = '';
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(200);
      const rows = await page.evaluate((name) => {
        const text = (e) => (e?.textContent || '').trim().toUpperCase();
        const box = [...document.querySelectorAll('[data-testid="league-round"]')].find((r) => text(r.querySelector('[data-testid="round-name"]')) === name);
        return [...(box?.querySelectorAll('[data-testid="match"]') || [])].map((m) => ({
          id: `${text(m.querySelector('[data-testid="teams-home-name"]'))}-${text(m.querySelector('[data-testid="teams-away-name"]'))}`,
          odds: [...m.querySelectorAll('[data-testid="match-odd-value"]')].map(text),
        }));
      }, round.name.toUpperCase());
      const now = JSON.stringify(rows);
      // wait for loaded odds that are not still the previous button's, and have stopped changing
      if (rows.length && rows.every((r) => r.odds.length === 2 && reader.parseOdd(r.odds[0])) && now !== lastRead && now === previous) {
        lastRead = now;
        return Object.fromEntries(rows.map((r) => [r.id, reader.parseOdd(r.odds[0])]));
      }
      previous = now;
    }
    throw new Error(`the O/U ${line} odds did not show`);
  }

  const watch = (bets, kickoff) => watchRound(page, bets, kickoff, log);

  async function upcoming(league) {
    await open(league);
    const [round] = await reader.readRounds(page);
    const week = +(/\d+/.exec(round?.name || '') || [])[0];
    const matches = (round?.matches || []).map((m) => ({ home: m.home.toUpperCase(), away: m.away.toUpperCase() }));
    const seconds = timer(round?.timer);
    if (!week || seconds === null || matches.length < 3) throw new Error(`could not read the next ${league.name} round`);
    league.perRound = matches.length;                        // a round is complete in the results when it has this many rows
    const known = Object.values(league.defaults).flat();
    if (!matches.some((m) => known.includes(m.home) || known.includes(m.away))) {
      throw new Error(`none of the default teams (${known.join(', ')}) is in the round shown for ${league.name}. Teams seen: ${matches.map((m) => `${m.home}-${m.away}`).join(' ')}`);
    }
    return { week, name: round.name, matches, kickoff: Date.now() + seconds * 1000 };
  }

  async function table() {
    await page.locator('[data-testid="standings-button"]').first().click();
    await page.waitForTimeout(500);
    await page.getByText(/^Standings$/i).first().click({ timeout: 3000 }).catch(() => {});
    let found = [];
    for (let i = 0; i < 24 && !found.length; i++) {
      await page.waitForTimeout(250);
      found = parseTable(await page.evaluate(() => document.body.innerText));
    }
    await results.closeWindow().catch(() => {});
    return found;
  }

  // the 1 / X / 2 odds of every fixture, shown on the default (Popular) view
  async function winOdds(round) {
    const rows = (await reader.readRounds(page)).find((r) => r.name === round.name);
    const all = await page.evaluate((name) => {
      const text = (e) => (e?.textContent || '').trim().toUpperCase();
      const box = [...document.querySelectorAll('[data-testid="league-round"]')].find((r) => text(r.querySelector('[data-testid="round-name"]')) === name);
      return [...(box?.querySelectorAll('[data-testid="match"]') || [])].map((m) => [...m.querySelectorAll('[data-testid="match-odd-value"]')].map(text));
    }, round.name.toUpperCase());
    return Object.fromEntries((rows?.matches || []).map((m, i) => [`${m.home}-${m.away}`.toUpperCase(), (all[i] || []).slice(0, 3).map(reader.parseOdd)]));
  }

  // opens a market once, then reads the wanted labels for each fixture
  async function marketOdds(round, matches, category, labels) {
    const opened = await market.openMarketCategory(category, { roundName: round.name, ...matches[0] }, { market: category });
    if (opened.status !== 'MARKET_CATEGORY_OPENED') throw new Error(`${category} did not open (${opened.status})`);
    const out = {};
    for (const match of matches) {
      const { grid } = await reader.readFixtureGrid(page, round.name, match.home, match.away, { expectedLabels: labels });
      const found = Object.fromEntries(Object.entries(grid).map(([k, v]) => [key(k), reader.parseOdd(v)]));
      if (!labels.some((l) => found[key(l)])) log(`  no ${category} odds for ${match.home} v ${match.away}`);
      out[`${match.home}-${match.away}`] = found;
    }
    return out;
  }

  const cards = async (league, week) => (await results.readCards(league, week)).cards.filter((c) => c.complete);
  return { open, upcoming, table, winOdds, marketOdds, openOverUnder, overLine, watch, cards };
}
module.exports = { createSite, parseTable };
