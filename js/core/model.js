/* What each kind of record holds (r.rec says which kind it is), and a check that a record from a file or another device is sound. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { ids, money, dates } = SS;

  const str = max => v => typeof v === 'string' && v.length <= max;
  const bool = v => typeof v === 'boolean';
  const int = v => Number.isSafeInteger(v);
  const id = v => ids.isUuid(v);
  const opt = f => v => v == null || f(v);
  const oneOf = (...list) => v => list.includes(v);
  const list = f => v => Array.isArray(v) && v.every(f);
  const cents = v => money.isCents(v);
  const isStamp = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && !isNaN(Date.parse(v));
  const isClock = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v || '');

  const TX_TYPES = ['expense', 'income', 'refund', 'cardPayoff'];
  const METHOD_KINDS = ['ach', 'debit', 'credit', 'cash'];

  const KINDS = {
    CategoryGroup: { name: str(100), sortOrder: int, archived: bool, isTithing: opt(bool) },
    Category: { groupId: id, name: str(100), sortOrder: int, isGoal: bool, isTithing: bool, archived: bool, payees: opt(list(str(200))) },
    Goal: { categoryId: id, targetCents: cents, targetDate: opt(dates.isDay) },
    MonthAssignment: { month: dates.isMonth, categoryId: id, assignedCents: cents },
    PaymentMethod: { name: str(100), kind: oneOf(...METHOD_KINDS), reminderDelayDays: opt(int), archived: opt(bool), last4: opt(str(4)), accountLast4: opt(str(4)) },
    Transaction: {
      date: dates.isDay, payee: str(200), amountCents: v => cents(v) && v > 0, type: oneOf(...TX_TYPES),
      isPaycheck: opt(bool), tithingCents: opt(cents), paymentMethodId: opt(id), categoryId: opt(id), note: opt(str(2000)),
      receiptId: opt(id), splitIds: opt(list(id)), createdAt: opt(isStamp), importKey: opt(str(200)), cleared: opt(bool),
      covers: opt(list(c => c && id(c.transactionId) && cents(c.cents))),
    },
    Split: { transactionId: id, categoryId: id, amountCents: cents },
    Receipt: { store: opt(str(200)), date: opt(dates.isDay), subtotalCents: opt(cents), taxCents: opt(cents), feesCents: opt(cents), discountCents: opt(cents), totalCents: opt(cents), rawText: opt(str(50000)), itemIds: opt(list(id)) },
    ReceiptItem: { receiptId: id, description: str(200), amountCents: cents, categoryId: opt(id) },
    Settings: { reminderTime: isClock, tithingRatePercent: v => typeof v === 'number' && v >= 0 && v <= 100, tithingReminderOn: bool, fastOfferingCents: opt(cents), passphraseHint: opt(str(200)), setupDone: opt(bool), savingsLast4: opt(list(str(4))) },
  };

  /* Returns what's wrong with a record, or null. */
  function problem(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return 'not a record';
    const spec = Object.hasOwn(KINDS, r.rec) ? KINDS[r.rec] : null;
    if (!spec) return 'unknown kind';
    if (!id(r.id)) return 'bad id';
    if (!isStamp(r.updatedAt)) return 'bad updatedAt';
    if (typeof r.deviceId !== 'string' || r.deviceId.length > 64) return 'bad deviceId';
    if (typeof r.deleted !== 'boolean') return 'bad deleted';
    for (const k of Object.keys(spec)) if (!spec[k](r[k])) return `${r.rec}: bad ${k}`;
    return null;
  }

  /* Whether a replaces b: the later edit wins, and the device id settles a tie. */
  function newer(a, b) {
    if (!b) return true;
    if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt;
    return a.deviceId > b.deviceId;
  }

  const FIXED = {
    settings: ids.derived('settings'),
    tithingGroup: ids.derived('group', 'tithing'),
    tithing: ids.derived('category', 'tithing'),
  };
  const DEFAULT_SETTINGS = { reminderTime: '09:00', tithingRatePercent: 10, tithingReminderOn: false, fastOfferingCents: 500, passphraseHint: '', setupDone: false };
  const METHOD_LABEL = { ach: 'Direct ACH', debit: 'Debit card', credit: 'Credit card', cash: 'Cash' };
  const TYPE_LABEL = { expense: 'Expense', income: 'Income', refund: 'Refund', cardPayoff: 'Card payoff' };
  /* Built-in and starter records carry this time, so a real edit on any device always beats them. */
  const EPOCH = '1970-01-01T00:00:00.000Z';

  const CHURCH = 'Church donations';      // the group Tithing is in
  const STARTER = [
    [CHURCH, ['Fast offering']],
    ['Housing', ['Rent or mortgage', 'Utilities', 'Internet and phone', 'Home improvement']],
    ['Food', ['Groceries', 'Eating out']],
    ['Transportation', ['Fuel', 'Car insurance', 'Car repairs']],
    ['Personal', ['Clothing', 'Health', 'Fun', 'Gym', 'Subscriptions']],
    ['Savings', ['Emergency fund']],
  ];

  /* Starter categories that came later. Budgets set up before then get them too. */
  const STARTER_LATER = [[CHURCH, 'Fast offering'], ['Housing', 'Home improvement'], ['Personal', 'Gym'], ['Personal', 'Subscriptions']];

  SS.model = { KINDS, TX_TYPES, METHOD_KINDS, METHOD_LABEL, TYPE_LABEL, FIXED, DEFAULT_SETTINGS, EPOCH, CHURCH, STARTER, STARTER_LATER, problem, newer, isStamp, isClock };
})(globalThis);
