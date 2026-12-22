# Bundesliga section of the backend (additions only)

Nothing that exists is changed except TWO added lines in `index.js`. The section has its own routes, models and collections, so it can never touch `/betking` (Catalogue A and B).

## Add to your backend repo
1. Copy these 4 files into the SAME folders of your backend (they are all new):
   - `Controllers/bundesligaCtrl.js`
   - `Models/bundesligaModel.js`
   - `Routes/bundesligaRoute.js`
   - `test/bundesliga.test.js`
2. In `index.js`, directly under the line `app.use('/betking', require('./Routes/catalogueaBKRoute'));` add:
```js
//Bundesliga section (Catalogue C and D): its own routes, models and collections, separate from /betking
app.use('/bundesliga', require('./Routes/bundesligaRoute'));
```
3. Environment: set `BUNDESLIGA_SYNC_KEY` on the server (any long secret). If you do not set it, `LALIGA_SYNC_KEY` is used instead, so the section works the day you deploy it. With neither set, every route except `/wake` answers 503: it is never open.
4. Deploy. Check: `curl https://YOUR-BACKEND/bundesliga/wake` must answer `{"ok":true,"awake":true,"section":"bundesliga",...}`.

## Routes (all except /wake need the header `x-sync-key`)
- `GET /bundesliga/wake`
- Catalogue C: `GET /bundesliga/results`, `POST /bundesliga/results/weeks`, `PUT /bundesliga/results/tally/bundesliga`, `DELETE /bundesliga/results?confirm=yes` (wipes ONLY the Bundesliga results and tally)
- Catalogue D: `POST /bundesliga/odds/weeks`, `POST /bundesliga/odds/complete`, `GET /bundesliga/odds/latest?league=bundesliga`, `GET /bundesliga/odds/percentiles`
- Alerts: `POST /bundesliga/signal`, `/lifecycle`, `/notice` reuse the existing alert handlers unchanged (one email + one Telegram message per event id).

## Collections created (new)
`bundesliga_result_weeks`, `bundesliga_tallies`, `bundesliga_odds_weeks`, `bundesliga_odds_cycles`.

The section accepts only league `bundesliga`, rounds of at most 9 matches and weeks 1 to 34, so another league's data cannot be sent into it by mistake.
