# catalog-gbud (Bundesliga only, top two)
Same strategy as Catalog F. It prints the bets it WOULD place; it has no bet-placing code.

## Run it
1. Open a terminal inside this folder (needs Node 18+ and Google Chrome).
2. `npm install`  (once)
3. `npm test`  (should show 4 passing)
4. `node run.js --show --rounds 2`  (watch two rounds and compare with the site)
5. `node run.js`  (runs until Ctrl+C; run it again to carry on)

`--bankroll 20000` sets starting money for a new run. `--reset` starts again from zero.

## Notes
- It only ever opens Bundesliga. It keeps its own Chrome in `~/.catalog-gbud`, so it can run beside GCL.
- Top two of the table, own pot each, one ₦10,000 balance (shown in bright green). Below 3.00 Win & GG: that team is skipped.
- Weeks 1 and 2 use the default teams: Bayern (BMU) / Dortmund (BVB). Team codes are in `src/leagues.js`.
- Files: `run.js` start here; `src/engine.js` stake formulas; `src/turn.js` the rules; `src/site.js` + `src/page/` read the site; `data/` log, state, screenshots.
