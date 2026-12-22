# Catalog F, GBUD and GCL (leader only): how to set up and run

Three separate projects. Each has its own folder, Chrome, save file and ₦10,000. Only the team that LEADS the table is played.
- `catalog-f`: Premier League, Serie A and La Liga (the original one that goes EPL, Serie A, La Liga)
- `catalog-gbud`: Bundesliga only
- `catalog-gcl`: Champions League only

## One-time setup (in each folder you want to use)
1. Unzip this file.
2. Terminal: `cd catalog-f` (or catalog-gbud / catalog-gcl), then `npm install`, then `npm test` (should pass).
   You can reuse your existing node_modules by copying it, but `npm install` is quick.

## First check (watch it)
`node run.js --show --rounds 2` in each folder, then compare with the site.

## Normal running
`node run.js` in each folder (use a separate terminal for each). Stop with Ctrl+C. Run again to carry on.
`node run.js --reset` starts fresh. Old save files that had a 2nd team still load; use --reset for a clean test.

## Push to GitHub
In each folder: `git add .`, `git commit -m "Leader only"`, `git push`. The `data` folder is not pushed.

## If something goes wrong
Send me the last lines of `data/log.txt` and the pictures in `data/screenshots` from that folder.
