// Regression checks for suggested codes. Run: node tests/check.js
const assert = require('assert');
const E = require('../engine.js');
const cpt = (txt, ctx) => E.generate(txt, ctx).sections.map((s) => s.cpt.map((c) => c.code + (c.mods.length ? '-' + c.mods.join('-') : '')).join(', ')).join(' | ');
const cases = [
  ['normal screening, Medicare', 'Cecum reached. Boston 3 3 3. Withdrawal time 8 minutes. Entire colon normal.', { payer: 'medicare', indications: { colonoscopy: 'screen_avg' } }, 'G0121'],
  ['normal screening, commercial, family history', 'Cecum reached. Boston 2 2 2. Withdrawal time 7 minutes. Normal colon.', { payer: 'commercial', indications: { colonoscopy: 'screen_fhx' } }, '45378-33'],
  ['incomplete, commercial', 'Unable to advance beyond the hepatic flexure due to solid stool, procedure incomplete. Boston 1 1 2.', { payer: 'commercial', indications: { colonoscopy: 'screen_avg' } }, '45378-33-52'],
  ['EMR plus tattoo', 'Cecum reached. Boston 3 3 3. Ascending colon 25 mm flat polyp, lifted and snare resected by EMR, retrieved. Tattoo placed distal to the site.', { payer: 'commercial', indications: { colonoscopy: 'surv_adenoma' } }, '45390-33, 45381-33-59 or XS'],
  ['snare + cold forceps, Medicare screening', 'Cecum reached. Boston 3 3 3. Cecum 6 mm polyp cold snare retrieved. Transverse colon two 3 mm polyps removed with cold forceps.', { payer: 'medicare', indications: { colonoscopy: 'screen_avg' } }, '45385-PT, 45380-PT-59 or XS'],
  ['EGD varices + bleeding ulcer', 'Large esophageal varices, banded with 5 bands. Duodenal bulb 1 cm ulcer with visible vessel treated with epinephrine and 2 clips for hemostasis.', { indications: { egd: 'melena' } }, '43255, 43244-59 or XS'],
  ['EGD balloon dilation + biopsy', 'Schatzki ring at the GE junction dilated with 18 mm balloon. Antrum erythema, biopsied for H pylori.', { indications: { egd: 'dysphagia' } }, '43249, 43239-59 or XS'],
  ['ERCP stones', 'Deep biliary cannulation achieved. 3 stones in the CBD. Biliary sphincterotomy performed. Stones removed with balloon sweep, duct cleared.', { indications: { ercp: 'choledo' } }, '43264, 43262'],
  ['ERCP leak: sphincterotomy bundled into stent', 'Deep biliary cannulation achieved. Bile leak from the cystic duct stump. Biliary sphincterotomy performed. 10 French 7 cm plastic stent placed into the CBD.', { indications: { ercp: 'leak' } }, '43274'],
  ['ERCP failed cannulation', 'Unable to cannulate the bile duct despite multiple attempts. Periampullary diverticulum.', { procedure: 'ercp', indications: { ercp: 'choledo' } }, '43235'],
  ['ERCP two stent exchange', 'Biliary cannulation achieved over the stent. Two plastic stents in the CBD were exchanged.', { indications: { ercp: 'stent' } }, '43276, 43276-76 or 59'],
  ['ERCP dilated duct is not a dilation', 'Deep biliary cannulation achieved. Markedly dilated CBD to 15 mm. Distal CBD stricture dilated with a 6 mm balloon.', { indications: { ercp: 'stricture' } }, '43277'],
  ['ERCP cholangioscopy biopsy', 'Deep biliary cannulation achieved. SpyGlass cholangioscopy performed with biopsies of a hilar stricture.', { indications: { ercp: 'psc' } }, '43261, +43273'],
];
let fail = 0;
for (const [name, txt, ctx, want] of cases) {
  const got = cpt(txt, ctx);
  try { assert.strictEqual(got, want); console.log('ok   ', name); } catch (e) { fail++; console.log('FAIL ', name, '\n      want', want, '\n      got ', got); }
}
// templates: dictated findings fill organ fields, defaults print when silent
const t = E.generate('LA grade B esophagitis', { templates: { egd: E.TEMPLATES.egd['Organ by organ'] } }).report;
assert(/Esophagus: LA Grade B reflux esophagitis\./.test(t) && /Duodenum: Normal bulb/.test(t)); console.log('ok    template fill');
// EGD default template (Dee's format): four lines, "Normal." unless dictated
const d = E.generate('3 cm hiatal hernia on retroflexion. Duodenum normal, random biopsies for celiac.', {}).report;
assert(/Esophagus: Normal\.\nStomach: Normal\.\nDuodenum: Normal\. Biopsies[^\n]*\nRetroflexion: 3 cm sliding hiatal hernia\./.test(d), d); console.log('ok    EGD default template');
// Colonoscopy default template (Dee's format)
const c = E.generate('Cecum reached. Boston 3 3 3. Ascending colon 8 mm sessile polyp, cold snare, retrieved. Grade 2 internal hemorrhoids on retroflexion. Withdrawal time 9 minutes', { indications: { colonoscopy: 'screen_avg' } }).report;
assert(/Cecum: Normal\.\nAscending colon: 8 mm sessile polyp[^\n]*\nTransverse colon: Normal\.\nDescending colon: Normal\.\nSigmoid: Normal\.\nRectum: Grade 2 internal hemorrhoids\./.test(c), c);
assert(!/ADDITIONAL FINDINGS|Throughout the colon|Terminal ileum:/.test(c), c); console.log('ok    colonoscopy default template');
// Sorting by location: multi-segment and multi-organ findings go on every line they name
const ms = E.generate('Cecum reached. Diverticulosis in the sigmoid and descending colon. Hepatic flexure 4 mm polyp removed with cold snare. Rectosigmoid 3 mm polyp cold forceps. Internal hemorrhoids on retroflexion.', {}).report;
assert(/Cecum: Normal\.\nAscending colon: Normal\.\nTransverse colon: 4 mm[^\n]*\nDescending colon: Diverticulosis in the descending and sigmoid colon\.\nSigmoid: Diverticulosis in the descending and sigmoid colon\.[^\n]*3 mm[^\n]*\nRectum: Internal hemorrhoids\./.test(ms), ms);
assert(!/ADDITIONAL FINDINGS/.test(ms), ms); console.log('ok    colon multi-segment sorting');
const pan = E.generate('Cecum reached. Pandiverticulosis. 5 mm polyp removed with cold snare.', {}).report;
assert(/Throughout the colon: [^\n]*[Dd]iverticul/.test(pan) && /Location not dictated: 5 mm/.test(pan) && /Sigmoid: Normal\./.test(pan), pan); console.log('ok    colon throughout / unsited lines');
const mo = E.generate('Esophagus normal. Erythema in the antrum and duodenal bulb, biopsied. Small hiatal hernia on retroflexion.', {}).report;
assert(/Stomach: Erythematous mucosa in the gastric antrum and duodenal bulb\.[^\n]*\nDuodenum: Erythematous mucosa in the gastric antrum and duodenal bulb\./.test(mo), mo);
assert(!/ADDITIONAL FINDINGS/.test(mo), mo); console.log('ok    EGD multi-organ sorting');
process.exit(fail ? 1 : 0);
