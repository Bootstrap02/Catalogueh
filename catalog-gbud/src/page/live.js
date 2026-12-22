// Watches the round play on the league page. Nothing is clicked: the scores appear by themselves.
function parseLive(text, bets) {
  const flat = String(text).replace(/\s+/g, ' ');
  const at = flat.search(/All Fixtures this round/i);
  if (at < 0) return null;
  const week = flat.slice(0, at).search(/Week \d+(?!.*Week \d+)/i);
  const head = flat.slice(week < 0 ? Math.max(0, at - 200) : week, at);
  const rows = [];
  for (const b of bets) {
    const m = new RegExp(`\\b${b.home} (\\d{1,2}) ?- ?(\\d{1,2}) ${b.away}\\b`).exec(flat.slice(at));
    if (!m) return null;
    rows.push({ home: b.home, away: b.away, ft: [Number(m[1]), Number(m[2])] });
  }
  return { rows, fullTime: /\bFT\b/.test(head) };
}

// -> { rows } at full time, or null if the match could not be watched (e.g. the program was restarted)
async function watchRound(page, bets, kickoff, log) {
  if (Date.now() > kickoff + 60000) return null;
  await page.waitForTimeout(Math.max(0, kickoff - Date.now()));
  let last = '', seen = false;
  while (Date.now() < kickoff + 90000) {
    const now = parseLive(await page.evaluate(() => document.body.innerText).catch(() => ''), bets);
    if (now) {
      if (!seen) log('  watching the match...');
      seen = true;
      const scores = JSON.stringify(now.rows);
      if (now.fullTime && scores === last) return { rows: now.rows };
      last = now.fullTime ? scores : '';
    } else if (!seen && Date.now() > kickoff + 25000) break;
    await page.waitForTimeout(400);
  }
  const text = await page.evaluate(() => document.body.innerText).catch(() => '');
  log(`  could not watch this match to FT, reading the Results list instead. Screen text: ${text.replace(/\s+/g, ' ').slice(0, 250)}`);
  return null;
}
module.exports = { parseLive, watchRound };
