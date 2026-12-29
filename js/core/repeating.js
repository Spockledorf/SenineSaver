/* Finds payees that charge about the same amount on a steady schedule: subscriptions, rent, bills.
   Worked out from the purchases each time it's asked, so nothing about it is stored. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { dates } = SS;

  /* gap: the days allowed between two charges. Posting dates slip around weekends. late: how long
     after the last one it still counts as going. */
  const EVERY = [
    { key: 'month', label: 'every month', months: 1, gap: [25, 36], late: 45 },
    { key: 'quarter', label: 'every 3 months', months: 3, gap: [84, 98], late: 115 },
    { key: 'year', label: 'every year', months: 12, gap: [350, 380], late: 400 },
  ];
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const middle = list => { const s = [...list].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };

  /* The same day of the month n months on, or the month's last day. */
  function later(day, n) {
    const month = dates.addMonths(dates.monthOf(day), n), end = +dates.addDays(dates.addMonths(month, 1) + '-01', -1).slice(8);
    return `${month}-${String(Math.min(+day.slice(8), end)).padStart(2, '0')}`;
  }
  /* list is in date order. Two charges are enough when they're a year apart or exactly the same. */
  function schedule(list) {
    if (list.length < 2) return null;
    const gaps = list.slice(1).map((t, i) => days(list[i].date, t.date));
    const e = EVERY.find(x => gaps.every(g => g >= x.gap[0] && g <= x.gap[1]));
    return e && (list.length > 2 || e.key === 'year' || list[0].amountCents === list[1].amountCents) ? e : null;
  }
  /* The latest charges that keep a schedule, when the first ones didn't, such as a new account's first
     bills. It takes four, so ordinary shopping doesn't look like a bill. */
  function lately(list) {
    for (let i = 1; i <= list.length - 4; i++) if (schedule(list.slice(i))) return list.slice(i);
    return null;
  }
  /* Puts amounts that are close together in the same pile, so a subscription is found even when the
     same payee also gets ordinary purchases. A price can go up by a quarter and still match. */
  function piles(list) {
    const out = [];
    for (const t of [...list].sort((a, b) => a.amountCents - b.amountCents)) {
      const p = out[out.length - 1];
      if (p && t.amountCents <= p[0].amountCents * 1.25) p.push(t); else out.push([t]);
    }
    return out.map(p => p.sort((a, b) => (a.date < b.date ? -1 : 1)));
  }

  /* Returns {active, quiet, monthCents}. Each entry: {payee, cents, varies, every, last, next, count, categoryId}.
     quiet ones haven't been seen for a while: they stopped, or newer statements aren't in yet. */
  function repeating(L) {
    const today = L.today(), by = new Map();
    let newest = '';
    for (const t of L.store.all('Transaction')) {
      if (t.type !== 'expense' || t.date > today || t.importKey === SS.statements.OPENING) continue;
      if (t.date > newest) newest = t.date;
      const k = t.payee.toLowerCase();
      if (by.has(k)) by.get(k).push(t); else by.set(k, [t]);
    }
    const all = [];
    for (const list of by.values()) {
      list.sort((a, b) => (a.date < b.date ? -1 : 1));
      const whole = list.length > 2 && schedule(list) ? list : lately(list);
      for (const p of whole ? [whole] : piles(list)) {
        const every = schedule(p);
        /* Two alike a year apart mean little at a store that's used all the time. */
        if (!every || (every.key === 'year' && list.length > p.length * 2)) continue;
        const last = p[p.length - 1], amounts = p.map(t => t.amountCents), varies = Math.max(...amounts) > Math.min(...amounts) * 1.25;
        let n = every.months, next = later(last.date, n);
        const quiet = days(last.date, newest) > every.late;
        while (!quiet && next < today) next = later(last.date, n += every.months);
        const c = last.categoryId;
        all.push({ payee: last.payee, cents: varies ? middle(amounts.slice(-6)) : last.amountCents, varies, every, last: last.date, next: quiet ? null : next, count: p.length, categoryId: c || null, quiet });
      }
    }
    all.sort((a, b) => b.cents / b.every.months - a.cents / a.every.months);
    const active = all.filter(x => !x.quiet);
    return { active, quiet: all.filter(x => x.quiet), monthCents: Math.round(active.reduce((s, x) => s + x.cents / x.every.months, 0)) };
  }

  SS.repeating = repeating;
})(globalThis);
