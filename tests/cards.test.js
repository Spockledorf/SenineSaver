'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SS, app } = require('./helpers.js');

const visa = a => ({ paymentMethodId: a.m.visa });
const status = (a, t) => a.L.payoffStatus(a.store.get(t.id));

test('a $50 card purchase lowers its category once; paying it off changes no budget number', async () => {
  const a = await app();
  await a.income(100000);
  await a.L.assign('2026-07', a.cat('Groceries'), 20000);
  const t = await a.spend('Groceries', 5000, visa(a));
  assert.equal(a.in('Groceries').available, 15000);
  const before = JSON.stringify([...a.month().cats]) + a.month().toAssign;
  await a.payoff(5000);
  assert.equal(JSON.stringify([...a.month().cats]) + a.month().toAssign, before);
  assert.equal(status(a, t).status, 'paid');
  assert.equal(a.L.card(a.m.visa).owedCents, 0);
});

test('a small payoff covers the oldest purchases first', async () => {
  const a = await app();
  const t2 = await a.spend('Fuel', 3000, { ...visa(a), date: '2026-07-05' });
  const t1 = await a.spend('Fuel', 2000, { ...visa(a), date: '2026-07-01' });
  const t3 = await a.spend('Fuel', 4000, { ...visa(a), date: '2026-07-08' });
  const p = await a.payoff(3500);
  assert.equal(status(a, t1).status, 'paid');
  assert.deepEqual([status(a, t2).status, status(a, t2).paidCents, status(a, t2).remainingCents], ['readyToPay', 1500, 1500]);
  assert.equal(status(a, t3).status, 'readyToPay');
  assert.deepEqual(status(a, t2).payoffTransactionIds, [p.id]);
  assert.equal(a.L.card(a.m.visa).readyCents, 5500);
});

test('the user can pick which purchases a payoff covers', async () => {
  const a = await app();
  const t1 = await a.spend('Fuel', 2000, { ...visa(a), date: '2026-07-01' });
  const t2 = await a.spend('Fuel', 3000, { ...visa(a), date: '2026-07-05' });
  await a.payoff(3000, { picked: [t2.id] });
  assert.equal(status(a, t1).status, 'readyToPay');
  assert.equal(status(a, t2).status, 'paid');
});

test('Waiting to post becomes Ready to pay after the card’s own delay', async () => {
  const a = await app();
  const t = await a.spend('Fuel', 2000, visa(a));
  assert.equal(status(a, t).status, 'waitingToPost');
  a.clock.today = '2026-07-16'; assert.equal(status(a, t).status, 'waitingToPost');
  a.clock.today = '2026-07-17'; assert.equal(status(a, t).status, 'readyToPay');
  await a.L.saveMethod({ id: a.m.visa, name: 'visa', kind: 'credit', reminderDelayDays: 4 });
  assert.equal(status(a, t).status, 'waitingToPost');
  const c = a.L.card(a.m.visa);
  assert.deepEqual([c.waitingCents, c.readyCents, c.owedCents], [2000, 0, 2000]);
});

test('a reminder is planned once a day from Ready to pay until it’s Paid', async () => {
  const a = await app();
  await a.spend('Fuel', 2000, visa(a));
  const now = SS.dates.at('2026-07-15', '12:00');
  const days = () => SS.reminders.plan(a.L, now).map(p => p.day);
  const d = days();
  assert.equal(d[0], '2026-07-17');
  assert.equal(new Set(d).size, d.length);
  assert.equal(d.length, 59);
  d.forEach((x, i) => assert.equal(x, SS.dates.addDays('2026-07-17', i)));
  const first = SS.reminders.plan(a.L, now)[0];
  assert.equal(first.at, SS.dates.at('2026-07-17', '09:00'));
  assert.match(first.title, /visa: \$20\.00/);
  await a.payoff(500);
  assert.match(SS.reminders.plan(a.L, now)[0].title, /\$15\.00/);
  await a.payoff(1500);
  assert.deepEqual(days(), []);
});

test('the reminder time can be changed, and today’s is skipped once it has passed', async () => {
  const a = await app();
  await a.spend('Fuel', 2000, { ...visa(a), date: '2026-07-01' });
  const at = h => SS.reminders.plan(a.L, SS.dates.at('2026-07-15', h))[0].day;
  assert.equal(at('08:59'), '2026-07-15');
  assert.equal(at('09:00'), '2026-07-16');
  await a.L.saveSettings({ reminderTime: '18:30' });
  assert.equal(at('12:00'), '2026-07-15');
  await assert.rejects(a.L.saveSettings({ reminderTime: '25:00' }), SS.RuleError);
});

test('the tithing reminder is off unless turned on', async () => {
  const a = await app();
  await a.income(100000, { isPaycheck: true });
  const now = SS.dates.at('2026-07-15', '12:00');
  assert.equal(SS.reminders.plan(a.L, now).length, 0);
  await a.L.saveSettings({ tithingReminderOn: true });
  const p = SS.reminders.plan(a.L, now);
  assert.equal(p[0].day, '2026-07-19');
  assert.equal(p[1].day, '2026-07-26');
});

test('debit, ACH and cash purchases never get a payoff status or a reminder', async () => {
  const a = await app();
  for (const k of ['debit', 'ach', 'cash']) {
    const t = await a.spend('Fuel', 1000, { paymentMethodId: a.m[k], date: '2026-07-01' });
    assert.equal(a.L.payoffStatus(t), null);
  }
  assert.deepEqual(SS.reminders.plan(a.L, SS.dates.at('2026-07-15', '12:00')), []);
  await assert.rejects(a.payoff(1000, { paymentMethodId: a.m.debit }), SS.RuleError);
});

test('an older purchase entered later doesn’t un-pay one already paid', async () => {
  const a = await app();
  const t = await a.spend('Fuel', 5000, { ...visa(a), date: '2026-07-05' });
  await a.payoff(5000);
  const late = await a.spend('Fuel', 700, { ...visa(a), date: '2026-07-01' });
  assert.equal(status(a, t).status, 'paid');
  assert.equal(status(a, late).status, 'readyToPay');
});

test('refunds and extra payments lower what a card owes', async () => {
  const a = await app();
  const t = await a.spend('Clothing', 5000, { ...visa(a), date: '2026-07-01' });
  await a.refund('Clothing', 2000, visa(a));
  assert.equal(a.L.card(a.m.visa).owedCents, 3000);
  await a.payoff(4000);
  const c = a.L.card(a.m.visa);
  assert.deepEqual([c.owedCents, c.creditCents, status(a, t).status], [0, 1000, 'paid']);
  await a.spend('Fuel', 1500, visa(a));
  assert.equal(a.L.card(a.m.visa).owedCents, 500);
});

test('changing or deleting a purchase or payoff keeps what’s owed right', async () => {
  const a = await app();
  const t = await a.spend('Fuel', 5000, { ...visa(a), date: '2026-07-01' });
  const p = await a.payoff(5000);
  await a.L.saveTransaction({ ...t, amountCents: 6000 });
  assert.equal(a.L.card(a.m.visa).owedCents, 1000);
  await a.L.saveTransaction({ ...a.store.get(p.id), amountCents: 6000 });
  assert.equal(a.L.card(a.m.visa).owedCents, 0);
  await a.L.deleteTransaction(p.id);
  assert.equal(a.L.card(a.m.visa).owedCents, 6000);
  await assert.rejects(a.L.saveMethod({ id: a.m.visa, name: 'visa', kind: 'debit' }), /kind can’t change/);
});
