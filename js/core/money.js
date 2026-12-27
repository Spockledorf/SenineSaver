/* Money is always whole cents. Nothing here uses floating point for an amount. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};

  const MAX_CENTS = 99999999999;   // $999,999,999.99

  /* "$1,234.56" -> 123456. Returns null for anything that isn't a plain amount. */
  function parse(text) {
    const s = String(text ?? '').trim().replace(/[−–]/g, '-').replace(/\s+/g, '');
    const m = /^(-)?\$?(-)?(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d{0,2}))?$/.exec(s);
    if (!m || (m[1] && m[2])) return null;
    const whole = m[3].replace(/,/g, ''), frac = m[4] || '';
    if (!whole && !frac) return null;
    if (whole.length > 9) return null;
    const cents = parseInt(whole || '0', 10) * 100 + parseInt(frac.padEnd(2, '0') || '0', 10);
    return (m[1] || m[2]) && cents ? -cents : cents;
  }

  function fmt(cents) {
    const a = Math.abs(cents);
    const whole = String(Math.trunc(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (cents < 0 ? '−' : '') + '$' + whole + '.' + String(a % 100).padStart(2, '0');
  }

  /* For filling an input box: "1234.56" */
  function plain(cents) {
    if (cents == null) return '';
    const a = Math.abs(cents);
    return (cents < 0 ? '-' : '') + Math.trunc(a / 100) + '.' + String(a % 100).padStart(2, '0');
  }

  /* ratePercent may have up to two decimals (10, 12.5). Half a cent rounds up. */
  function percentOf(cents, ratePercent) {
    const rate = BigInt(Math.round(ratePercent * 100));
    return Number((BigInt(cents) * rate + 5000n) / 10000n);
  }

  /* Splits total in proportion to weights so the parts add up to it exactly (largest remainder). */
  function spread(total, weights) {
    const w = weights.map(x => BigInt(Math.max(0, x)));
    const sum = w.reduce((a, b) => a + b, 0n);
    if (!weights.length) return [];
    if (total === 0) return weights.map(() => 0);
    if (sum === 0n) return weights.map((_, i) => (i === 0 ? total : 0));
    const abs = BigInt(Math.abs(total));
    const parts = w.map(x => (abs * x) / sum);
    const rest = w.map((x, i) => ({ i, r: (abs * x) % sum }));
    let left = Number(abs - parts.reduce((a, b) => a + b, 0n));
    rest.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
    for (let k = 0; left > 0; k++, left--) parts[rest[k].i] += 1n;
    return parts.map(p => (total < 0 ? -Number(p) : Number(p)));
  }

  const isCents = v => Number.isSafeInteger(v) && Math.abs(v) <= MAX_CENTS;

  SS.money = { parse, fmt, plain, percentOf, spread, isCents, MAX_CENTS };
})(globalThis);
