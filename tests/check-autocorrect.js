// Mis-heard dictation should be corrected before parsing. Run: node tests/check-autocorrect.js
const assert = require('assert');
const E = require('../engine.js');
const cases = [
  ['Deep biliary can you lation achieved with sphincter tone and wire', 'Deep biliary cannulation achieved with sphincterotome and wire'],
  ['Colin geogram showed 3 stones in the common bile duck', 'cholangiogram showed 3 stones in the common bile duct'],
  ['Biliary sphincter oughta me performed', 'Biliary sphincterotomy performed'],
  ['The papaya appeared normal', 'The papilla appeared normal'],
  ['10 friends 7 cm plastic stint placed into the see BD', '10 French 7 cm plastic stent placed into the CBD'],
  ['Balloon sweet, duct cleared. Floor oscopy time 4 minutes', 'balloon sweep, duct cleared. fluoroscopy time 4 minutes'],
  ['Terminal ilium intubated, normal', 'terminal ileum intubated, normal'],
  ['Cecil polyp removed with cold snore', 'sessile polyp removed with cold snare'],
  ['Esophageal various banded', 'Esophageal varices banded'],
  ['Shots key ring dilated', 'Schatzki ring dilated'],
  ['Pancreatic gram not obtained. Rectal endo methacin given', 'pancreatogram not obtained. Rectal indomethacin given'],
];
let fail = 0;
for (const [heard, want] of cases) {
  const got = E.autocorrect(heard).text;
  if (got.toLowerCase() !== want.toLowerCase()) { fail++; console.log('FAIL', JSON.stringify(heard), '\n  want', want, '\n  got ', got); } else console.log('ok  ', want);
}
// words that must NOT change
for (const keep of ['various findings were normal', 'the forest was', 'common bile duct', 'stented', 'papillary stenosis', 'colonoscopy', 'colon geography']) {
  const got = E.autocorrect(keep).text; if (got !== keep) { fail++; console.log('FAIL changed', keep, '->', got); } else console.log('ok   unchanged:', keep);
}
// user fixes + ignore
assert.strictEqual(E.autocorrect('the fater ampulla', [{ heard: 'fater', meant: 'Vater' }]).text, 'the Vater ampulla');
assert.strictEqual(E.autocorrect('stint', [], ['stent']).text, 'stint');
// end to end: mis-heard ERCP gives the right codes
const r = E.generate('Deep biliary can you lation achieved with sphincter tone and wire. Colin geogram showed 3 stones in the common bile duck. Biliary sphincter oughta me performed. Stones removed with balloon sweet, duct cleared.', { indications: { ercp: 'choledo' } });
assert.strictEqual(r.sections[0].kind, 'ercp');
assert.strictEqual(r.sections[0].cpt.map((c) => c.code).join(','), '43264,43262');
assert(r.corrections.length >= 4);
console.log('ok   end-to-end misheard ERCP ->', r.sections[0].cpt.map((c) => c.code).join(', '), '|', r.corrections.length, 'corrections');
// Real-world sample (de-identified) from iPhone dictation
const sample = 'CBD candidate with a BSC dream to and oh.035 inch guidewire placed into the right intrahepatic duct.  Cholangiogram showed dilated extrahepatic duct to 8mm with a 2-3mm proxima/mid CBD filling defecet.  A medium billy citron was done.';
assert.strictEqual(E.autocorrect(sample).text, 'CBD cannulated with a BSC Dreamtome and 0.035 inch guidewire placed into the right intrahepatic duct.  Cholangiogram showed dilated extrahepatic duct to 8mm with a 2-3mm proximal/mid CBD filling defect.  A medium biliary sphincterotomy was done.');
const rs = E.generate(sample, { indications: { ercp: 'choledo' } });
assert.strictEqual(rs.sections[0].cpt.map((c) => c.code).join(','), '43262'); // a dilated duct is a finding, not a balloon dilation
assert.deepStrictEqual(rs.unparsed, []);
console.log('ok   iPhone ERCP sample -> 43262, nothing dropped');
process.exit(fail ? 1 : 0);
