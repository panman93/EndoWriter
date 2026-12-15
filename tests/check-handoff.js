// Handoff crypto: same code -> same channel/key; wrong code cannot decrypt. Run: node tests/check-handoff.js
const assert = require('assert');
const H = require('../handoff.js');
(async () => {
  const code = H.newCode();
  assert(H.valid(code) && H.valid(H.pretty(code).toLowerCase()) && !H.valid('ABCD-EFGH-IJKL'));
  const a = await H.derive(code), b = await H.derive(H.pretty(code));
  assert.strictEqual(a.topic, b.topic);
  const env = await H.seal(a.key, { report: 'Report text '.repeat(400) });
  assert(!env.ct.includes('Report'));
  assert.strictEqual((await H.open(b.key, env)).report.length, 4800);
  const w = await H.derive(H.newCode());
  await assert.rejects(() => H.open(w.key, env));
  assert.notStrictEqual(w.topic, a.topic);
  console.log('ok   handoff: shared code decrypts, wrong code rejected, ciphertext opaque');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
