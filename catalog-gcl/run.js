#!/usr/bin/env node
// catalog-gcl: Champions League only. Nothing is ever bet.
//   node run.js [--show] [--reset] [--bankroll 10000] [--rounds N]
//   Own browser profile (~/.catalog-gcl), own save and log in ./data, so it can run beside GBUD.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const leagues = require('./src/leagues');
const { fresh } = require('./src/engine');
const { place, collect } = require('./src/turn');
const { createSite } = require('./src/site');
const { launchBrowser } = require('./src/page/browser');

const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const project = require('./package.json').name;
const active = leagues;
const dir = path.join(__dirname, 'data');
const file = path.join(dir, `state.json`);
fs.mkdirSync(dir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const log = (line = '') => { console.log(line); fs.appendFileSync(path.join(dir, `log.txt`), `${line.replace(/\x1b\[\d+m/g, '')}\n`); };

(async () => {
  if (args.includes('--reset') && fs.existsSync(file)) fs.renameSync(file, `${file}.${Date.now()}.bak`);
  const bankroll = value('--bankroll', 10000);
  const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : { start: bankroll, balance: bankroll, lowest: bankroll, lanes: {}, pending: {}, rounds: {}, readSeconds: {} };
  const save = () => fs.writeFileSync(file, JSON.stringify(state, null, 2));
  const config = {
    viewport: { width: 1280, height: 800 }, browserChannel: process.env.SIM_BROWSER_CHANNEL || 'chrome',
    profileDir: () => path.join(os.homedir(), `.${project}`, 'profile'),
  };
  const { context, page: firstPage } = await launchBrowser({ config, name: project, show: args.includes('--show') });
  const url = process.env.SIM_URL || 'https://m.betking.com/en-ng/virtuals/scheduled/leagues/kings-liga';
  const target = value('--rounds', Infinity);
  let alive = true;
  delete state.stopped;
  log(`catalog-gcl (GCL (Champions League)) started ${new Date().toLocaleString()}  balance N${Math.round(state.balance)}  (simulation only, Ctrl+C to stop)`);

  async function worker(league, page) {
    const say = (line = '') => log(line.startsWith('\n') ? `\n${league.tag} | ${line.slice(1)}` : `${league.tag} | ${line}`);
    const site = createSite({ page, url, log: say });
    const tools = {
      log: say, save, sleep,
      busy: () => {}, yieldTo: async () => {},
    };
    let errors = 0;
    while (alive && (state.rounds[league.key] || 0) < target && errors < 9) {
      try {
        if (!state.pending[league.key]) await place(site, state, league, tools);
        if (state.pending[league.key] && !(await collect(site, state, league, tools))) {
          say(`STOPPED: result of Week ${state.pending[league.key].week} not found. Check it by hand, then use --reset`);
          return;
        }
        errors = 0;
      } catch (error) {
        errors += 1;
        say(`  PROBLEM: ${error.message.split('\n')[0]}`);
        fs.mkdirSync(path.join(dir, 'screenshots'), { recursive: true });
        await page.screenshot({ path: path.join(dir, 'screenshots', `${league.key}-${Date.now()}.png`) }).catch(() => {});
        await sleep(5000);
      }
      await sleep(1500);
    }
    if (errors >= 9) say('STOPPED after 9 problems in a row. Send data/log.txt and data/screenshots.');
  }
  await Promise.all(active.map((league) => worker(league, firstPage)));
  await context.close();
})().catch((error) => { console.error(error.message); process.exit(1); });
