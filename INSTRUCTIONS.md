# Catalog GBUD + GCL: how to set up and run

You get two separate projects. Each has its own folder, Chrome, save file and ₦10,000.

## One-time setup (do it in each folder)
1. Unzip this file. You get the folders `catalog-gbud` (Bundesliga) and `catalog-gcl` (Champions League).
2. Terminal 1: `cd catalog-gbud`, then `npm install`, then `npm test` (4 passing).
3. Terminal 2: `cd catalog-gcl`, then `npm install`, then `npm test` (4 passing).

## First check (watch it, 2 rounds)
- Terminal 1: `node run.js --show --rounds 2`
- Terminal 2: `node run.js --show --rounds 2`
Two Chrome windows should open and both keep going. If one says "Could not start the browser", send me that message.

## Normal running
- Terminal 1 (inside catalog-gbud): `node run.js`
- Terminal 2 (inside catalog-gcl): `node run.js`
Stop with Ctrl+C. Run again to carry on. `node run.js --reset` starts fresh.

## Push to GitHub
In each folder: `git init`, `git add .`, `git commit -m "first version"`, then add your repo and `git push`.
(The `data` folder is not pushed.)

## If something goes wrong
Send me the last lines of `data/log.txt` and the pictures in `data/screenshots` from that folder.
