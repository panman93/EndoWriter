const E = require(require('path').join(__dirname, '..', 'engine.js'));
const colon = `Cecum reached, appendiceal orifice and ileocecal valve photographed. Terminal ileum intubated and normal.
Boston prep score three three two.
Cecum six millimeter sessile polyp removed with cold snare, retrieved.
Transverse colon two three millimeter polyps removed with cold forceps, retrieved.
Sigmoid colon fifteen millimeter pedunculated polyp removed with hot snare, two clips placed, retrieved.
Moderate diverticulosis in the sigmoid colon.
Grade 2 internal hemorrhoids on retroflexion.
Withdrawal time 11 minutes`;
let r = E.generate(colon, {procedure:'auto', payer:'medicare', indications:{colonoscopy:'screen_avg'}});
console.log(r.report); console.log(JSON.stringify(r.sections.map(s=>({cpt:s.cpt,notes:s.cptNotes,icd:s.icd.map(c=>c.code)})),null,1)); console.log(r.warnings, r.unparsed);
const egd = `LA grade B esophagitis. 3 cm sliding hiatal hernia. Patchy erythema in the antrum, biopsied for H pylori. Duodenum normal, random biopsies for celiac. Schatzki ring at the GE junction dilated with 18 mm balloon`;
r = E.generate(egd, {procedure:'auto', payer:'commercial', indications:{egd:'dysphagia'}});
console.log('\n=====\n'+r.report); console.log(JSON.stringify(r.sections.map(s=>({cpt:s.cpt,notes:s.cptNotes,icd:s.icd.map(c=>c.code)})),null,1)); console.log(r.warnings, r.unparsed);
