// Read-only BetKing reader: switches league tabs, reads rounds, odds, standings and results. No bet-slip code.
const reader = require('./page/laLigaReader');
const { createMarketReader } = require('./page/marketReader');
const { createResultsWindow } = require('./page/resultsWindow');

const timer = (t) => { const m = /(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
const key = (label) => label.toUpperCase().replace(/[\s.]/g, '');

// "01 ARS 35 22 6 7 67 30 37 72 02 BOU ..." -> [{ rank: 1, team: 'ARS', played: 35 }, ...] for the first two rows
function parseTable(text, rows = 2) {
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

  async function open(league) {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const tabs = page.locator('[data-testid^="league-switcher-tab-"]');
    await tabs.first().waitFor({ timeout: 20000 });
    await market.clearOverlays().catch(() => {});
    await tabs.nth(league.tabIndex).click();
    await page.waitForTimeout(2500);
  }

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
    await page.waitForTimeout(1500);
    await page.getByText(/^Standings$/i).first().click().catch(() => {});
    await page.waitForTimeout(1500);
    const found = parseTable(await page.evaluate(() => document.body.innerText));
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

  const cards = async (league) => (await results.readCards(league)).cards.filter((c) => c.complete);
  return { open, upcoming, table, winOdds, marketOdds, cards };
}
module.exports = { createSite, parseTable };
