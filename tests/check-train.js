// Dictation training: mishearings become fixes, correct or already-fixed words do not
const assert = require('assert');
const E = require('../engine.js');
const T = E.trainCheck;
assert(T('cecum', 'Cecum.').ok); console.log('ok    exact match ignores case and period');
assert(T("Barrett's esophagus", 'Barretts esophagus').ok); console.log('ok    apostrophes ignored');
const r = T('pneumobilia', 'Numa beelia.');
assert(!r.ok && r.fix.heard === 'Numa beelia' && r.fix.meant === 'pneumobilia', JSON.stringify(r)); console.log('ok    mishearing becomes a fix');
assert(T('pneumobilia', 'numa beelia', [r.fix]).ok); console.log('ok    saved fix now passes');
assert(E.autocorrect('There was numa beelia in the ducts.', [r.fix]).text.includes('pneumobilia')); console.log('ok    fix applies in a dictation');
assert(T('biliary sphincterotomy', 'Billy citron').ok); console.log('ok    built-in correction counts as right');
assert(T('cholangiogram', 'Colin geogram').ok); console.log('ok    built-in correction counts as right');
assert(T('cecum', 'the').unsafe && T('cecum', '').empty); console.log('ok    common words and blanks are never saved');
const all = Object.values(E.TRAIN_TERMS).flat();
assert(all.length >= 80 && new Set(all.map(E.trainNorm)).size === all.length); console.log('ok    term list', all.length, 'unique terms');
all.forEach((t) => assert(T(t, t).ok, 'term must pass itself: ' + t)); console.log('ok    every term passes when heard exactly');
