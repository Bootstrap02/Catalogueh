// The BUNDESLIGA section (mounted at /bundesliga in index.js). See Controllers/bundesligaCtrl.js.
const express = require("express");
const router = express.Router();
const ctrl = require("../Controllers/bundesligaCtrl");
// The alert handlers already exist for the /betking section: they only send one email + one Telegram message per event id and know
// nothing about leagues, so the Bundesliga section reuses them as they are (they are imported, not changed).
const { notifySignal, notifyLifecycle, notifyNotice } = require("../Controllers/catalogueaBKCtrl");

router.get("/wake", ctrl.wake);   // no key: it returns nothing private

router.use(ctrl.requireBundesligaKey);   // everything below needs the x-sync-key header

router.post("/signal", notifySignal);
router.post("/lifecycle", notifyLifecycle);
router.post("/notice", notifyNotice);

router.get("/results", ctrl.getAll);
router.post("/results/weeks", ctrl.postResultWeeks);
router.put("/results/tally/:league", ctrl.putTally);
router.delete("/results", ctrl.wipe);

router.post("/odds/weeks", ctrl.postOddsWeeks);
router.post("/odds/complete", ctrl.postOddsComplete);
router.get("/odds/latest", ctrl.getLatest);
router.get("/odds/percentiles", ctrl.getPercentiles);

module.exports = router;
