/*
 * EndoWriter handoff: send a finished report from the phone to a computer.
 * End-to-end encrypted. Both devices derive the AES-256-GCM key AND the relay
 * channel name from a 12-character pairing code shown on the computer, so the
 * relay only ever sees random-looking ciphertext on a random channel. Messages
 * are sent with caching disabled, so the relay forwards them to the open
 * computer page and does not keep them. Nothing is stored on the computer
 * beyond the open browser tab.
 */
(function (root) {
  'use strict';
  const RELAY = (root.ENDOWRITER_RELAY || 'https://ntfy.sh').replace(/\/$/, '');
  const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L
  const SALT = new TextEncoder().encode('endowriter-handoff-v1');
  const CHUNK = 3000; // relay messages must stay under 4096 bytes
  const te = new TextEncoder(), td = new TextDecoder();

  function newCode() {
    const r = crypto.getRandomValues(new Uint8Array(12));
    let s = ''; for (const b of r) s += ALPHA[b % ALPHA.length];
    return s;
  }
  const clean = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const valid = (c) => clean(c).length === 12 && [...clean(c)].every((ch) => ALPHA.includes(ch));
  const pretty = (c) => clean(c).replace(/(.{4})(?=.)/g, '$1-');

  async function derive(code) {
    const base = await crypto.subtle.importKey('raw', te.encode(clean(code)), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: SALT, iterations: 150000 }, base, 512));
    const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const topic = 'ew' + [...bits.slice(32, 52)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return { key, topic };
  }

  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function squeeze(u8, dir) {
    if (typeof CompressionStream === 'undefined') return u8;
    const s = new Blob([u8]).stream().pipeThrough(dir ? new CompressionStream('deflate-raw') : new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  async function seal(key, obj) {
    let data = te.encode(JSON.stringify(obj));
    const z = typeof CompressionStream !== 'undefined';
    if (z) data = await squeeze(data, true);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
    return { iv: b64(iv), z: z ? 1 : 0, ct: b64(ct) };
  }
  async function open(key, env) {
    let data = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, key, unb64(env.ct)));
    if (env.z) data = await squeeze(data, false);
    return JSON.parse(td.decode(data));
  }

  const me = Math.random().toString(36).slice(2, 10);
  async function post(topic, body) {
    const r = await fetch(`${RELAY}/${topic}?cache=no`, { method: 'POST', body }); // query form avoids a CORS preflight
    if (!r.ok) throw new Error('relay ' + r.status);
  }

  // Listen on the channel; calls onMsg(obj, kind) for each complete decrypted message.
  function listen(ch, onMsg, onState) {
    const parts = new Map();
    let es = null, closed = false;
    const start = () => {
      es = new EventSource(`${RELAY}/${ch.topic}/sse`);
      es.onopen = () => onState && onState('open');
      es.onerror = () => { onState && onState('error'); };
      es.onmessage = async (ev) => {
        let m; try { m = JSON.parse(JSON.parse(ev.data).message || 'null'); } catch (e) { return; }
        if (!m || m.from === me || !m.id) return;
        const p = parts.get(m.id) || { n: m.n, got: [], kind: m.k };
        p.got[m.i] = m.d; parts.set(m.id, p);
        if (p.got.filter((x) => x !== undefined).length !== p.n) return;
        parts.delete(m.id);
        const env = JSON.parse(p.got.join(''));
        try { onMsg(await open(ch.key, env), p.kind, m.id); } catch (e) { onState && onState('badkey'); }
      };
    };
    start();
    return { close() { closed = true; es && es.close(); }, get closed() { return closed; } };
  }

  async function send(ch, obj, kind) {
    const env = JSON.stringify(await seal(ch.key, obj));
    const id = Math.random().toString(36).slice(2, 12);
    const n = Math.ceil(env.length / CHUNK);
    for (let i = 0; i < n; i++) await post(ch.topic, JSON.stringify({ from: me, id, k: kind || 'report', i, n, d: env.slice(i * CHUNK, (i + 1) * CHUNK) }));
    return id;
  }

  // Phone side: send and wait for the computer's receipt.
  async function sendWithReceipt(code, obj, timeoutMs) {
    const ch = await derive(code);
    return new Promise((resolve, reject) => {
      let id = null; let done = false;
      const fin = (ok, err) => { if (done) return; done = true; l.close(); clearTimeout(t); ok ? resolve(true) : reject(err); };
      const l = listen(ch, (msg, kind) => { if (kind === 'ack' && msg.ack === id) fin(true); }, () => {});
      const t = setTimeout(() => fin(false, new Error('no-receipt')), timeoutMs || 15000);
      // give the subscription a moment to open before sending
      setTimeout(() => send(ch, obj, 'report').then((x) => { id = x; }).catch((e) => fin(false, e)), 700);
    });
  }

  const API = { newCode, valid, pretty, clean, derive, listen, send, sendWithReceipt, seal, open, RELAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.EndoHandoff = API;
})(typeof window !== 'undefined' ? window : globalThis);
