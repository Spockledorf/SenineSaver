/* The file that goes to the gist: compressed, then locked with AES-256-GCM. The key comes from the
   passphrase through PBKDF2-SHA256. Only the header below is readable without it. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { subtle } = root.crypto;
  const ITER = 600000, APP = 'seninesaver';
  const te = new TextEncoder(), td = new TextDecoder();

  function toB64(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
  function fromB64(s) { const bin = atob(s), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; }
  const random = n => root.crypto.getRandomValues(new Uint8Array(n));
  const newKdf = () => ({ name: 'PBKDF2-SHA256', iter: ITER, salt: toB64(random(16)) });
  const sameKdf = (a, b) => !!a && !!b && a.salt === b.salt && a.iter === b.iter;

  async function deriveKey(passphrase, kdf, extractable = false) {
    const base = await subtle.importKey('raw', te.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(kdf.salt), iterations: kdf.iter }, base, { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);
  }
  const exportKey = async key => toB64(await subtle.exportKey('raw', key));
  const importKey = raw => subtle.importKey('raw', fromB64(raw), 'AES-GCM', true, ['encrypt', 'decrypt']);

  async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }

  /* The header is authenticated too, so changing it makes the file refuse to open. */
  const aad = h => te.encode(JSON.stringify([h.app, h.v, h.cipher, h.kdf.name, h.kdf.iter, h.kdf.salt, h.zip]));

  async function seal(data, key, kdf) {
    const head = { app: APP, v: 1, cipher: 'AES-256-GCM', kdf, zip: 'gzip' };
    const iv = random(12);
    const plain = await pipe(te.encode(JSON.stringify(data)), new CompressionStream('gzip'));
    const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(head) }, key, plain);
    return { ...head, iv: toB64(iv), ct: toB64(ct) };
  }
  /* Throws BadData unless this is a file this app wrote with settings it trusts. */
  function checkHeader(f) {
    if (!f || typeof f !== 'object' || f.app !== APP) throw new SS.BadData('That isn’t a Senine Saver sync file.');
    if (f.v !== 1) throw new SS.BadData('That file was made by a newer version of Senine Saver. Update this app first.');
    const k = f.kdf || {};
    if (f.cipher !== 'AES-256-GCM' || k.name !== 'PBKDF2-SHA256' || !Number.isInteger(k.iter) || k.iter < ITER || k.iter > 1e7 || typeof k.salt !== 'string' || typeof f.iv !== 'string' || typeof f.ct !== 'string') throw new SS.BadData('The synced file is damaged.');
    return f;
  }
  async function open(file, key) {
    checkHeader(file);
    let plain;
    try { plain = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(file.iv), additionalData: aad(file) }, key, fromB64(file.ct)); }
    catch (e) { throw new SS.WrongPassphrase('That passphrase didn’t open the synced data. Check it and try again.'); }
    return JSON.parse(td.decode(await pipe(new Uint8Array(plain), new DecompressionStream('gzip'))));
  }

  /* A short secret (the GitHub token) locked with the same key. */
  async function sealText(text, key) { const iv = random(12); return { iv: toB64(iv), ct: toB64(await subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(text))) }; }
  async function openText(box, key) {
    try { return td.decode(await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv) }, key, fromB64(box.ct))); }
    catch (e) { throw new SS.WrongPassphrase('That passphrase isn’t right. Check it and try again.'); }
  }

  SS.WrongPassphrase = class WrongPassphrase extends Error {};
  SS.crypt = { ITER, newKdf, sameKdf, deriveKey, exportKey, importKey, seal, open, checkHeader, sealText, openText };
})(globalThis);
