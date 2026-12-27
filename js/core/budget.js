/* The every-dollar budget. Everything here is worked out from transactions and assignments; no
   balance is ever stored, so none can drift.

   Tithing: the 10% set aside from a paycheck is kept on the paycheck itself (tithingCents) and
   counted as assigned to Tithing in that month. If it were added to the month's Tithing assignment
   instead, two devices that each saved a paycheck before syncing would keep only one of the two,
   and deleting a paycheck would leave its tithing behind. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { dates, model } = SS;
  const TITHING = model.FIXED.tithing;

  /* The categories a purchase or refund touches: [{categoryId, cents}], refunds negative. */
  function lines(store, tx) {
    if (tx.type !== 'expense' && tx.type !== 'refund') return [];
    const sign = tx.type === 'refund' ? -1 : 1;
    if (tx.splitIds && tx.splitIds.length) {
      return tx.splitIds.map(id => store.raw(id)).filter(Boolean).map(s => ({ categoryId: s.categoryId, cents: sign * s.amountCents }));
    }
    return [{ categoryId: tx.categoryId, cents: sign * tx.amountCents }];
  }

  class Budget {
    constructor(store) { this.store = store; this.version = -1; }

    refresh() {
      if (this.version === this.store.version) return;
      this.version = this.store.version;
      this.months = new Map();
      const M = new Map();           // month -> {income, assigned, auto, spent}
      const at = m => { let x = M.get(m); if (!x) M.set(m, x = { income: 0, assigned: new Map(), auto: 0, spent: new Map() }); return x; };
      const bump = (map, k, v) => map.set(k, (map.get(k) || 0) + v);
      const used = new Set(this.store.all('Category').map(c => c.id));
      for (const t of this.store.all('Transaction')) {
        const m = at(dates.monthOf(t.date));
        if (t.type === 'income') { m.income += t.amountCents; if (t.isPaycheck) m.auto += t.tithingCents || 0; }
        else for (const l of lines(this.store, t)) { bump(m.spent, l.categoryId, l.cents); used.add(l.categoryId); }
      }
      for (const a of this.store.all('MonthAssignment')) if (used.has(a.categoryId) && a.assignedCents) bump(at(a.month).assigned, a.categoryId, a.assignedCents);
      this.activity = M;
      this.used = used;
      this.first = [...M.keys()].sort()[0] || null;
      this.last = null;              // the latest month worked out so far
    }

    /* {toAssign, income, assignedTotal, spentTotal, overspentIn, cats: Map(id -> {carried, assigned, auto, spent, available})} */
    month(month) {
      this.refresh();
      const empty = () => ({ month, income: 0, assignedTotal: 0, spentTotal: 0, overspentIn: 0, toAssign: 0, cats: new Map([...this.used].map(id => [id, { carried: 0, assigned: 0, auto: 0, spent: 0, available: 0 }])) });
      if (!this.first || month < this.first) return empty();
      let m = this.last ? dates.addMonths(this.last, 1) : this.first;
      for (; m <= month; m = dates.addMonths(m, 1)) {
        const prev = this.months.get(dates.addMonths(m, -1));
        const act = this.activity.get(m);
        const cats = new Map();
        let assignedTotal = 0, spentTotal = 0, overspentIn = 0;
        for (const id of this.used) {
          const before = prev ? prev.cats.get(id).available : 0;
          if (before < 0) overspentIn -= before;
          const auto = id === TITHING && act ? act.auto : 0;
          const assigned = ((act && act.assigned.get(id)) || 0) + auto;
          const spent = (act && act.spent.get(id)) || 0;
          const carried = Math.max(0, before);
          assignedTotal += assigned; spentTotal += spent;
          cats.set(id, { carried, assigned, auto, spent, available: carried + assigned - spent });
        }
        const income = act ? act.income : 0;
        const toAssign = (prev ? prev.toAssign : 0) + income - assignedTotal - overspentIn;
        this.months.set(m, { month: m, income, assignedTotal, spentTotal, overspentIn, toAssign, cats });
        this.last = m;
      }
      return this.months.get(month);
    }

    /* Tithing set aside and given, for all time and for one year. */
    tithing(year, ratePercent) {
      let assigned = 0, given = 0, givenYear = 0, paychecksYear = 0;
      for (const t of this.store.all('Transaction')) {
        const inYear = t.date.startsWith(year + '-');
        if (t.type === 'income' && t.isPaycheck) { assigned += t.tithingCents || 0; if (inYear) paychecksYear += t.amountCents; }
        for (const l of lines(this.store, t)) if (l.categoryId === TITHING) { given += l.cents; if (inYear) givenYear += l.cents; }
      }
      for (const a of this.store.all('MonthAssignment')) if (a.categoryId === TITHING) assigned += a.assignedCents;
      return { owed: assigned - given, givenYear, expectedYear: SS.money.percentOf(paychecksYear, ratePercent) };
    }

    topPayees(month, n = 5) {
      const by = new Map();
      for (const t of this.store.all('Transaction')) {
        if (dates.monthOf(t.date) !== month || (t.type !== 'expense' && t.type !== 'refund')) continue;
        const key = t.payee.trim().toLowerCase();
        const e = by.get(key) || { payee: t.payee.trim(), cents: 0, count: 0 };
        e.cents += t.type === 'refund' ? -t.amountCents : t.amountCents;
        if (t.type === 'expense') e.count++;
        by.set(key, e);
      }
      return [...by.values()].filter(e => e.cents > 0).sort((a, b) => b.cents - a.cents).slice(0, n);
    }
  }

  SS.Budget = Budget;
  SS.budgetLines = lines;
})(globalThis);
