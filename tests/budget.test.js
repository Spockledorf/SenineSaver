'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SS, app } = require('./helpers.js');
const { money } = SS;

test('amounts are read and written as whole cents', () => {
  for (const [s, c] of [['1,234.56', 123456], ['$12', 1200], ['.5', 50], ['12.', 1200], ['-3.10', -310], ['−$3.10', -310], ['0.07', 7], ['1234567.89', 123456789]]) assert.equal(money.parse(s), c, s);
  for (const s of ['', 'abc', '1.234', '12,34', '--5', '$', '.', '1e5', '99999999999']) assert.equal(money.parse(s), null, s);
  assert.equal(money.fmt(-123456), '−$1,234.56');
  assert.equal(money.fmt(5), '$0.05');
  assert.equal(money.plain(-305), '-3.05');
});

test('assigning all income brings To assign to exactly $0.00', async () => {
  const a = await app();
  await a.income(333333);
  await a.L.assign('2026-07', a.cat('Groceries'), 111111);
  await a.L.assign('2026-07', a.cat('Fuel'), 222221);
  assert.equal(a.month().toAssign, 1);
  await a.L.moveMoney('2026-07', null, a.cat('Fuel'), 1);
  assert.equal(a.month().toAssign, 0);
  await a.L.assign('2026-07', a.cat('Fuel'), 222223);
  assert.equal(a.month().toAssign, -1);
});

test('positive Available carries over; negative resets and lowers next month’s To assign', async () => {
  const a = await app();
  await a.income(100000);
  await a.L.assign('2026-07', a.cat('Groceries'), 30000);
  await a.L.assign('2026-07', a.cat('Fuel'), 5000);
  await a.spend('Groceries', 10000);
  await a.spend('Fuel', 8000);
  assert.equal(a.in('Fuel').available, -3000);
  assert.equal(a.month().toAssign, 65000);
  assert.equal(a.in('Groceries', '2026-08').carried, 20000);
  assert.equal(a.in('Groceries', '2026-08').available, 20000);
  assert.equal(a.in('Fuel', '2026-08').available, 0);
  assert.equal(a.month('2026-08').toAssign, 62000);
  assert.equal(a.month('2026-08').overspentIn, 3000);
  assert.equal(a.month('2027-03').toAssign, 62000, 'the overspending is only taken out once');
  assert.equal(a.in('Groceries', '2027-03').available, 20000);
});

test('covering overspending moves assigned money and leaves transactions alone', async () => {
  const a = await app();
  await a.income(50000);
  await a.L.assign('2026-07', a.cat('Groceries'), 50000);
  await a.spend('Fuel', 2000);
  const before = JSON.stringify(a.store.all('Transaction'));
  await a.L.moveMoney('2026-07', a.cat('Groceries'), a.cat('Fuel'), 2000);
  assert.equal(a.in('Fuel').available, 0);
  assert.equal(a.in('Groceries').available, 48000);
  assert.equal(a.month().toAssign, 0);
  assert.equal(JSON.stringify(a.store.all('Transaction')), before);
});

test('a refund raises its category’s Available', async () => {
  const a = await app();
  await a.spend('Clothing', 6000);
  await a.refund('Clothing', 2500);
  assert.equal(a.in('Clothing').available, -3500);
  assert.equal(a.in('Clothing').spent, 3500);
});

test('income counts in the month of its date', async () => {
  const a = await app();
  await a.income(10000, { date: '2026-07-31' });
  await a.income(500, { date: '2026-08-01' });
  assert.equal(a.month('2026-06').toAssign, 0);
  assert.equal(a.month('2026-07').toAssign, 10000);
  assert.equal(a.month('2026-08').toAssign, 10500);
});

test('a $1,234.56 paycheck sets aside $123.46 and leaves $1,111.10 to assign', async () => {
  const a = await app();
  const t = await a.income(123456, { isPaycheck: true });
  assert.equal(a.in('Tithing').assigned, 12346);
  assert.equal(a.month().toAssign, 111110);
  await a.L.setTithing(t.id, 15000);
  assert.equal(a.in('Tithing').assigned, 15000);
  assert.equal(a.month().toAssign, 108456);
  await assert.rejects(a.L.setTithing(t.id, 123457), SS.RuleError);
});

test('income that isn’t a paycheck sets aside no tithing', async () => {
  const a = await app();
  await a.income(123456);
  assert.equal(a.in('Tithing').assigned, 0);
  assert.equal(a.month().toAssign, 123456);
});

test('giving the tithing brings tithing owed back to $0.00', async () => {
  const a = await app();
  await a.income(123456, { isPaycheck: true });
  assert.equal(a.L.budget.tithing('2026', 10).owed, 12346);
  await a.spend('Tithing', 12346);
  assert.deepEqual(a.L.budget.tithing('2026', 10), { owed: 0, givenYear: 12346, expectedYear: 12346 });
});

test('assigning Tithing by hand keeps what paychecks set aside, and deleting a paycheck takes its tithing with it', async () => {
  const a = await app();
  const t = await a.income(100000, { isPaycheck: true });
  await a.L.assign('2026-07', a.cat('Tithing'), 12000);
  assert.equal(a.in('Tithing').assigned, 12000);
  await a.income(100000, { isPaycheck: true });
  assert.equal(a.in('Tithing').assigned, 22000);
  await a.L.deleteTransaction(t.id);
  assert.equal(a.in('Tithing').assigned, 12000);
});

test('Tithing can be renamed but not archived, deleted or moved', async () => {
  const a = await app(), id = a.cat('Tithing');
  await a.L.saveCategory({ id, name: 'Tithes' });
  assert.equal(a.L.categoryName(id), 'Tithes');
  await assert.rejects(a.L.archiveCategory(id), SS.RuleError);
  await assert.rejects(a.L.deleteCategory(id), SS.RuleError);
  await assert.rejects(a.L.saveCategory({ id, name: 'x', groupId: a.L.groups()[1].id }), SS.RuleError);
  assert.equal(a.L.groups()[0].id, SS.model.FIXED.tithingGroup);
});

test('categories with transactions are archived, not deleted, and their money goes back to To assign', async () => {
  const a = await app();
  await a.income(10000);
  await a.L.assign('2026-07', a.cat('Fun'), 4000);
  await a.spend('Fun', 1000);
  await assert.rejects(a.L.deleteCategory(a.cat('Fun')), /archive it instead/);
  await a.L.archiveCategory(a.cat('Fun'));
  assert.equal(a.in('Fun').available, 0);
  assert.equal(a.month().toAssign, 9000);
  await a.L.assign('2026-07', a.cat('Health'), 500);
  await a.L.deleteCategory(a.L.categories().find(c => c.name === 'Health').id);
  assert.equal(a.month().toAssign, 9000);
});

test('goals: progress is what’s available, and the rest is spread over the months left', async () => {
  const a = await app();
  await a.income(100000);
  const group = a.L.groups().find(g => g.name === 'Savings').id;
  const id = await a.L.saveGoal({ name: 'Trip', groupId: group, targetCents: 100000, targetDate: '2026-10-31' });
  const g = a.store.get(id);
  await a.L.moveMoney('2026-07', null, g.categoryId, 20000);
  const s = a.L.goalState(g, '2026-07');
  assert.deepEqual([s.saved, s.left, s.perMonth, s.late], [20000, 80000, 20000, false]);
  assert.equal(a.L.goalState(g, '2026-12').late, true);
  await a.L.removeGoal(id);
  assert.equal(a.month().toAssign, 100000);
});

test('a duplicate date, amount and payee is found', async () => {
  const a = await app();
  const t = await a.spend('Groceries', 2347, { payee: 'Corner Market' });
  const probe = { date: '2026-07-15', amountCents: 2347, payee: ' corner  market ' };
  assert.equal(a.L.findDuplicate(probe).id, t.id);
  assert.equal(a.L.findDuplicate({ ...probe, id: t.id }), null, 'a transaction isn’t its own duplicate');
  assert.equal(a.L.findDuplicate({ ...probe, amountCents: 2348 }), null);
  assert.equal(a.L.findDuplicate({ ...probe, date: '2026-07-14' }), null);
});

test('the category last used with a payee is suggested', async () => {
  const a = await app();
  await a.spend('Fun', 100, { payee: 'Costco', date: '2026-07-10' });
  await a.spend('Groceries', 100, { payee: 'Costco', date: '2026-07-12' });
  assert.equal(a.L.suggestCategory('costco'), a.cat('Groceries'));
  assert.equal(a.L.suggestCategory('elsewhere'), null);
  await a.L.archiveCategory(a.cat('Groceries'));
  assert.equal(a.L.suggestCategory('costco'), a.cat('Fun'));
});

test('dates never move month', () => {
  const d = SS.dates;
  assert.equal(d.addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(d.addDays('2026-11-01', 1), '2026-11-02');
  assert.equal(d.addMonths('2026-01', -1), '2025-12');
  assert.equal(d.isDay('2026-02-30'), false);
  assert.equal(d.ofDate(new Date(2026, 6, 31, 23, 59)), '2026-07-31');
});
