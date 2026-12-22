# Bundesliga update: Catalogue C, Catalogue D and the backend section

One option only: **HT/FT 1X** (the team leads at half-time, the match is a draw). No 6-0, no correct scores, no other stake options.
**The rule: percentile 20 or below = signal after 2 seasons without a 1X; percentile above 20 = signal after 3 seasons (the maximum).**

## What is in this zip
| Folder | What it is | Where it goes |
|---|---|---|
| `Cataloguec/` | the results recorder (reads every 10 minutes, signals, paper tracking) | a NEW GitHub repo |
| `Catalogued/` | the odds collector (HT/FT odds, one season, then stops) | a NEW GitHub repo |
| `Backend-additions/` | 4 NEW files for your backend + 2 lines for `index.js` (see its README) | into your existing backend repo |

Catalogue A, Catalogue B and everything already in your backend are **not touched**.

## Steps, in this order
1. **Backend first.** Follow `Backend-additions/README-BUNDESLIGA-API.md`: copy the 4 files, add the 2 lines to `index.js`, set `BUNDESLIGA_SYNC_KEY`, deploy, check `/bundesliga/wake`.
2. **Catalogue D.** Put `Catalogued/` in its own folder/repo. `npm install`, `npx playwright install chromium`, `bash run.sh setup` (backend address + key), **`bash run.sh probe`** (check it reads the HT/FT odds; send me the output if anything looks wrong), then `bash run.sh odds`. About an hour later the season's odds are in the backend.
3. **Catalogue C.** Same install, `bash run.sh setup`, `bash run.sh pull-odds`, then `bash run.sh percentiles` (look at the spread), then `bash run.sh results` and leave it running. U sends to the backend.
4. Stay on paper (`bash run.sh paper`) until there are dozens of settled signals.

## What I checked, and what I could not
Checked: 30 automatic tests in C, 4 in D, 4 for the backend section (all pass), and a full run-through with the real client code of C and D against the real backend controllers (D uploads a 34-week season, the backend produces percentiles for all 18 teams, C downloads them, records seasons, uploads, wipes). The backend's two older test files could not run here only because the `resend` package is not installed in my workspace; I did not change them.
NOT checked (I cannot reach BetKing or your servers): the live BetKing pages (the Bundesliga tab position and the "Kings Bundliga" window title come from your screenshots and the old code), and a real Express + MongoDB run of the new routes. That is why Catalogue D has the `probe` step, and why `bash run.sh show` lets you watch Catalogue C work.

## Things to know
- Club names marked `?` in `automation/observer/leagues.js` (Mainz, Schalke, Paderborn, Elversberg) are my guesses from the badges; fix them if wrong.
- Stake targets are N500 (percentile 20 or below) and N1000 (above 20). You did not give stakes for this rule, so tell me if you want other amounts (they are `baseStake` and `stakeStep` in `rules.json`).
- A day of 12 hours holds about 14 Bundesliga seasons, but only if the results are read at least every 12 minutes without a gap. A gap makes a season UNKNOWN in the paper ledger.
- Whether an option "due" after missed seasons is more likely to hit is still **unproven**. The paper tracking is there to test it with real data before you stake money.
