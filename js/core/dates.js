/* Dates are local calendar days ("2026-07-04") and months ("2026-07"), never timestamps. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const pad = n => String(n).padStart(2, '0');

  const ofDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ofDate(new Date());
  const utc = day => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const ofUTC = d => `${String(d.getUTCFullYear()).padStart(4, '0')}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

  function isDay(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
    const [y, m, d] = s.split('-').map(Number);
    if (y < 1900 || y > 2200) return false;
    const x = new Date(Date.UTC(y, m - 1, d));
    return x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
  }
  const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || '');
  const monthOf = day => day.slice(0, 7);
  /* Done in UTC so daylight saving can't add or drop a day. */
  function addDays(day, n) { const d = utc(day); d.setUTCDate(d.getUTCDate() + n); return ofUTC(d); }
  function addMonths(month, n) {
    const [y, m] = month.split('-').map(Number);
    const i = y * 12 + (m - 1) + n;
    return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
  }
  function monthsBetween(a, b) {
    const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number);
    return (y2 - y1) * 12 + (m2 - m1);
  }
  const weekday = day => utc(day).getUTCDay();
  const show = (iso, opt) => utc(iso).toLocaleDateString(undefined, { timeZone: 'UTC', ...opt });
  const monthLabel = m => show(m + '-01', { month: 'long', year: 'numeric' });
  const monthShort = m => show(m + '-01', { month: 'short' });
  const dayLabel = d => show(d, { month: 'short', day: 'numeric', year: 'numeric' });
  const dayShort = d => show(d, { month: 'short', day: 'numeric' });
  /* The moment a clock time happens on a day, in this device's time zone. */
  function at(day, hhmm) {
    const [y, m, d] = day.split('-').map(Number), [h, mi] = hhmm.split(':').map(Number);
    return new Date(y, m - 1, d, h, mi, 0, 0).getTime();
  }

  SS.dates = { ofDate, today, isDay, isMonth, monthOf, addDays, addMonths, monthsBetween, weekday, monthLabel, monthShort, dayLabel, dayShort, at };
})(globalThis);
