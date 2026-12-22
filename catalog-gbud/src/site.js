// Read-only BetKing reader: switches league tabs, reads rounds, odds, standings and results. No bet-slip code.
const reader = require('./page/laLigaReader');
const { createMarketReader } = require('./page/marketReader');
const { createResultsWindow } = require('./page/resultsWindow');

const { parseOverUnder } = require('./goals');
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

  // Over 2.5 odd of every fixture, from the "O/U 2.5" chip on the Popular view (one click).
  async function over25(round) {
    const chip = page.getByText(/^\s*O\/U\s*2\.5\s*$/i).first();
    await chip.click({ timeout: 4000 });
    let rows = [];
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(200);
      rows = await page.evaluate((name) => {
        const text = (e) => (e?.textContent || '').trim().toUpperCase();
        const box = [...document.querySelectorAll('[data-testid="league-round"]')].find((r) => text(r.querySelector('[data-testid="round-name"]')) === name);
        return [...(box?.querySelectorAll('[data-testid="match"]') || [])].map((m) => ({
          id: `${text(m.querySelector('[data-testid="teams-home-name"]'))}-${text(m.querySelector('[data-testid="teams-away-name"]'))}`,
          odds: [...m.querySelectorAll('[data-testid="match-odd-value"]')].map(text),
        }));
      }, round.name.toUpperCase());
      if (rows.length && rows.every((r) => r.odds.length === 2 && reader.parseOdd(r.odds[0]))) {
        return Object.fromEntries(rows.map((r) => [r.id, reader.parseOdd(r.odds[0])]));
      }
    }
    throw new Error('the O/U 2.5 odds did not show');
  }

  // Over 1.5 / 2.5 / 3.5 / 4.5 of one fixture, from More Markets > Over/Under
  async function overLines(round, match) {
    await market.openMarketCategory('Over/Under', { roundName: round.name, ...match }, { market: 'Over/Under' });
    await reader.readFixtureGrid(page, round.name, match.home, match.away, { expectedLabels: [] });
    let text = '';
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(200);
      text = await page.evaluate(({ name, home, away }) => {
        const t = (e) => (e?.textContent || '').trim().toUpperCase();
        const row = [...document.querySelectorAll('[data-testid="match"]')].find((m) => t(m.querySelector('[data-testid="teams-home-name"]')) === home
          && t(m.querySelector('[data-testid="teams-away-name"]')) === away && t(m.closest('[data-testid="league-round"]')?.querySelector('[data-testid="round-name"]')) === name);
        return row ? row.innerText : '';
      }, { name: round.name.toUpperCase(), home: match.home, away: match.away });
      const odds = parseOverUnder(text);
      if (odds) return odds;
    }
    throw new Error(`Over/Under odds not understood for ${match.home}-${match.away}. Page text: ${text.replace(/\s+/g, ' ').slice(0, 300)}`);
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

  const cards = async (league, week) => (await results.readCards(league, week)).cards.filter((c) => c.complete);
  return { open, upcoming, table, winOdds, marketOdds, over25, overLines, cards };
}
module.exports = { createSite, parseTable };
