// This project plays ONE league only. tabIndex = position of the league tab on the page.
// Team codes are the site's short names; if a default team is not found, the log lists the codes it saw: add the right one here.
const anyTeam = { includes: () => true };   // results are matched by week + both team codes, so no team list is needed
const make = (o) => ({ teams: anyTeam, perRound: 9, weeks: 40, window: 10, roundMin: 3, ...o });
module.exports = [
  make({ key: 'bundesliga', tag: 'BUN', name: 'Bundesliga (Kings Bundliga)', tabIndex: 4,
    titleRegex: /Kings\s+Bund\w*/i, tabLabel: /^KINGS\s+BUND\w*$/i,
    defaults: { '1ST': ['BMU', 'BAY', 'FCB'], '2ND': ['BVB', 'DOR'] }, firstResult: 30, poll: 6 }),
];
