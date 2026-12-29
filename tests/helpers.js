'use strict';
for (const f of ['money', 'dates', 'ids', 'model', 'store', 'budget', 'cards', 'split', 'ledger', 'reminders', 'receipt-parser', 'crypto', 'sync', 'backup', 'statements', 'repeating']) require('../js/core/' + f + '.js');
const { SS } = globalThis;

/* A set-up app in memory, with a clock the test controls. */
async function app({ today = '2026-07-15', methods = true } = {}) {
  const clock = { today, now: Date.parse(today + 'T12:00:00Z') };
  const store = await new SS.Store(new SS.MemoryDB(), { now: () => (clock.now += 1000) }).open();
  const L = new SS.Ledger(store, { today: () => clock.today });
  await L.ensureBuiltins();
  await L.addStarter(SS.model.STARTER);
  const cat = name => L.categories({ archived: true }).find(c => c.name === name).id;
  const m = {};
  if (methods) for (const [k, kind] of [['visa', 'credit'], ['debit', 'debit'], ['ach', 'ach'], ['cash', 'cash']]) m[k] = await L.saveMethod({ name: k, kind });
  const tx = (type, o) => L.saveTransaction({ type, date: clock.today, payee: 'Someone', paymentMethodId: type === 'income' ? null : m.debit, ...o });
  return {
    clock, store, L, cat, m,
    spend: (c, amountCents, o = {}) => tx('expense', { categoryId: cat(c), amountCents, ...o }),
    refund: (c, amountCents, o = {}) => tx('refund', { categoryId: cat(c), amountCents, ...o }),
    income: (amountCents, o = {}) => tx('income', { amountCents, isPaycheck: false, ...o }),
    payoff: (amountCents, o = {}) => tx('cardPayoff', { amountCents, paymentMethodId: m.visa, payee: '', ...o }),
    month: (mo = clock.today.slice(0, 7)) => L.budget.month(mo),
    in: (c, mo = clock.today.slice(0, 7)) => L.budget.month(mo).cats.get(cat(c)),
  };
}
module.exports = { SS, app };
