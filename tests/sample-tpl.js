const E = require(process.argv[2] || require('path').join(__dirname, '..', 'engine.js'));
const colon = 'Cecum reached, landmarks photographed. Terminal ileum intubated, normal. Boston 3 3 2. Ascending colon 8 mm sessile polyp, cold snare, retrieved. Grade 2 internal hemorrhoids on retroflexion. Withdrawal time 11 minutes';
for (const [k, txt, ind] of [['colonoscopy', colon, {colonoscopy:'screen_avg'}], ['egd','LA grade B esophagitis. Antrum erythema, biopsied for H pylori', {egd:'gerd'}], ['ercp','Deep biliary cannulation achieved. 3 stones in the CBD. Biliary sphincterotomy performed. Stones removed with balloon sweep, duct cleared. Pancreatogram not obtained. Fluoroscopy time 4 minutes', {ercp:'choledo'}]]) {
  for (const name of Object.keys(E.TEMPLATES[k])) {
    const r = E.generate(txt, { payer: 'medicare', indications: ind, date: '2026-12-15', physician: 'Dr. Test', templates: { [k]: E.TEMPLATES[k][name] } });
    console.log(`\n===== ${k} / ${name}\n` + r.report.split('IMPRESSION')[0].split('FINDINGS:')[1] + '| warn: ' + r.warnings.join(' / '));
  }
}
// custom with fixed text + missing finding
const r = E.generate(colon, { payer:'medicare', indications:{colonoscopy:'screen_avg'}, templates:{colonoscopy:'COLONOSCOPY\nColon: {{COLON|Normal}}\nImpression: {{IMPRESSION}}\nFoo {{BOGUS}}'} });
console.log('\n===== custom\n'+r.report+'\nwarn: '+r.warnings.join(' / '));
