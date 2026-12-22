// This project plays ONE league only. tabIndex = position of the league tab on the page.
// Team codes are the site's short names; if a default team is not found, the log lists the codes it saw: add the right one here.
const anyTeam = { includes: () => true };   // results are matched by week + both team codes, so no team list is needed
const make = (o) => ({ teams: anyTeam, perRound: 9, weeks: 40, window: 10, roundMin: 3, ...o });
module.exports = [
  make({ key: 'champions', tag: 'CL ', name: 'Champions League (Kings Champions)', tabIndex: 2,
    titleRegex: /Kings\s+Champions/i, tabLabel: /^KINGS\s+CHAMPIONS$/i,
    defaults: { '1ST': ['PSG'], '2ND': ['ARS'] }, firstResult: 40, poll: 8 }),
];
