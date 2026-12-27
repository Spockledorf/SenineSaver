/* Works out which notifications to set ahead of time, so they arrive with the app closed. Each one
   is dated: as long as a card has something Ready to pay on a day, that day gets a reminder. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { dates, money } = SS;
  const DAYS_AHEAD = 60, MAX_PLANNED = 300;     // Android allows an app 500 alarms

  function plan(ledger, now) {
    const s = ledger.settings(), start = dates.ofDate(new Date(now)), out = [];
    for (let i = 0; i <= DAYS_AHEAD; i++) {
      const day = dates.addDays(start, i), at = dates.at(day, s.reminderTime);
      if (at <= now) continue;
      for (const c of ledger.store.all('PaymentMethod')) {
        if (c.kind !== 'credit') continue;
        const cents = readyOn(ledger, c, day);
        if (cents > 0) out.push({ kind: 'payoff', at, day, cardId: c.id, title: `Pay ${c.name}: ${money.fmt(cents)}`, body: `${money.fmt(cents)} in posted purchases is ready to pay. Tap to record the payoff.` });
      }
      if (s.tithingReminderOn && dates.weekday(day) === 0) {
        const { owed } = ledger.budget.tithing(day.slice(0, 4), s.tithingRatePercent);
        if (owed > 0) out.push({ kind: 'tithing', at, day, title: `Tithing owed: ${money.fmt(owed)}`, body: 'Set aside from your paychecks and not given yet.' });
      }
      if (out.length >= MAX_PLANNED) break;
    }
    return out.slice(0, MAX_PLANNED);
  }
  function readyOn(ledger, card, day) {
    let sum = 0;
    for (const p of ledger.card(card.id).purchases) if (p.remainingCents && day >= p.readyOn) sum += p.remainingCents;
    return sum;
  }
  /* The same reminder always gets the same id, so unchanged ones are left alone. */
  function idOf(p) {
    let h = 0; for (const c of [p.kind, p.day, p.at, p.cardId, p.title].join('|')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return 1 + (h % 2000000000);
  }

  SS.reminders = { plan, idOf, DAYS_AHEAD };
})(globalThis);
