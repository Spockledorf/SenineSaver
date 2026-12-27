/* Credit cards: what each purchase still owes and whether it's time to pay it.

   A payoff keeps the list of purchases it was saved against (covers), so entering an older purchase
   later can't quietly un-pay one that was already paid. Status is worked out from that list and
   today's date each time instead of being stored, because Waiting to post turns into Ready to pay
   just by a day going by. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { dates } = SS;

  const order = (a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1)
    : (a.createdAt || '') !== (b.createdAt || '') ? ((a.createdAt || '') < (b.createdAt || '') ? -1 : 1)
      : a.id < b.id ? -1 : 1);

  const delayOf = card => (Number.isInteger(card.reminderDelayDays) ? card.reminderDelayDays : 2);

  /* ignore: the id of a payoff being edited, so it can be worked out afresh. */
  function cardState(store, card, today, ignore) {
    const txs = store.all('Transaction').filter(t => t.paymentMethodId === card.id && t.id !== ignore).sort(order);
    const purchases = txs.filter(t => t.type === 'expense').map(t => ({
      transactionId: t.id, tx: t, paidCents: 0, remainingCents: t.amountCents, payoffTransactionIds: [], readyOn: dates.addDays(t.date, delayOf(card)),
    }));
    const byId = new Map(purchases.map(p => [p.transactionId, p]));
    const pay = (p, cents, payoffId) => {
      p.paidCents += cents; p.remainingCents -= cents;
      if (payoffId && !p.payoffTransactionIds.includes(payoffId)) p.payoffTransactionIds.push(payoffId);
    };
    const credits = [];
    for (const t of txs) {
      if (t.type === 'refund') { credits.push({ cents: t.amountCents }); continue; }
      if (t.type !== 'cardPayoff') continue;
      let left = t.amountCents;
      for (const c of t.covers || []) {
        const p = byId.get(c.transactionId);
        if (!p) continue;
        const n = Math.min(left, c.cents, p.remainingCents);
        if (n > 0) { pay(p, n, t.id); left -= n; }
      }
      if (left > 0) credits.push({ cents: left, payoffId: t.id });
    }
    /* Refunds, and anything paid beyond what a payoff was saved against, go to the oldest purchases. */
    let creditCents = 0;
    for (const c of credits) {
      for (const p of purchases) {
        if (!c.cents) break;
        const n = Math.min(c.cents, p.remainingCents);
        if (n > 0) { pay(p, n, c.payoffId); c.cents -= n; }
      }
      creditCents += c.cents;
    }
    let waitingCents = 0, readyCents = 0;
    for (const p of purchases) {
      p.status = p.remainingCents === 0 ? 'paid' : today >= p.readyOn ? 'readyToPay' : 'waitingToPost';
      if (p.status === 'readyToPay') readyCents += p.remainingCents;
      else if (p.status === 'waitingToPost') waitingCents += p.remainingCents;
    }
    return { card, purchases, waitingCents, readyCents, owedCents: waitingCents + readyCents, creditCents };
  }

  /* Which purchases a payoff covers: the ones picked, or all unpaid ones, oldest first. */
  function cover(state, amountCents, pickedIds) {
    const picked = pickedIds && new Set(pickedIds);
    const covers = [];
    let left = amountCents;
    for (const p of state.purchases) {
      if (left <= 0) break;
      if (!p.remainingCents || (picked && !picked.has(p.transactionId))) continue;
      const cents = Math.min(left, p.remainingCents);
      covers.push({ transactionId: p.transactionId, cents });
      left -= cents;
    }
    return covers;
  }

  const STATUS_LABEL = { waitingToPost: 'Waiting to post', readyToPay: 'Ready to pay', paid: 'Paid' };

  SS.cards = { cardState, cover, delayOf, STATUS_LABEL };
})(globalThis);
