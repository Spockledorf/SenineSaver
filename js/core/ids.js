(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  function shape(bytes, version) {
    bytes[6] = (bytes[6] & 0x0f) | (version << 4);
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const h = hex(bytes);
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  const uuid = () => shape(root.crypto.getRandomValues(new Uint8Array(16)), 4);

  /* The same words always give the same UUID. Used where two devices can each create what must be
     one record, such as July's assignment for Groceries: with random ids both copies would survive
     a sync and be counted twice. */
  function derived(...parts) {
    const text = 'seninesaver\u0000' + parts.join('\u0000');
    const out = new Uint8Array(16);
    for (let part = 0; part < 4; part++) {
      let h = 0x811c9dc5 ^ Math.imul(part + 1, 0x9e3779b1);
      for (let i = 0; i < text.length; i++) {
        h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
        h ^= h >>> 15;
      }
      h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
      h ^= h >>> 16;
      for (let k = 0; k < 4; k++) out[part * 4 + k] = (h >>> (k * 8)) & 255;
    }
    return shape(out, 8);
  }
  const isUuid = s => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);

  SS.ids = { uuid, derived, isUuid };
})(globalThis);
