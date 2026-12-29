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

test('a budget set up before Gym and Home improvement gets them once, in their groups', async () => {
  const a = await app(), { L, store } = a, later = L.laterStarters();
  for (const c of later) store.byId.delete(c.id);       // as an older version left it
  store.touch();
  assert.equal(L.categories().some(c => c.name === 'Gym'), false);
  await L.addLaterStarters();
  const where = n => store.get(store.get(a.cat(n)).groupId).name;
  assert.equal(where('Subscriptions'), 'Personal'); assert.equal(where('Gym'), 'Personal'); assert.equal(where('Home improvement'), 'Housing');
  await L.saveCategory({ id: a.cat('Home improvement'), name: 'House projects' });
  await L.deleteCategory(a.cat('Gym'));
  await L.addLaterStarters();
  const names = L.categories().map(c => c.name);
  assert.ok(!names.includes('Gym')); assert.ok(!names.includes('Home improvement')); assert.ok(names.includes('House projects'));
});

test('one you made with the same name isn’t doubled, and one unchecked in setup stays out until it’s checked', async () => {
  const a = await app(), { L, store } = a;
  for (const c of L.laterStarters()) store.byId.delete(c.id);
  store.touch();
  await L.saveCategory({ name: 'gym', groupId: store.get(a.cat('Fun')).groupId });
  await L.addLaterStarters();
  assert.equal(L.categories().filter(c => c.name.toLowerCase() === 'gym').length, 1);

  const b = new SS.Ledger(await new SS.Store(new SS.MemoryDB()).open());
  await b.addStarter([['Personal', ['Fun']]]);
  await b.addLaterStarters();
  assert.deepEqual(b.categories().map(c => c.name), ['Fun']);
  await b.addStarter([['Personal', ['Fun', 'Gym']]]);
  assert.deepEqual(b.categories().map(c => c.name), ['Fun', 'Gym']);
});

test('starting over removes only the categories you added, and can be undone', async () => {
  const a = await app(), { L, store } = a, names = () => L.categories().map(c => c.name).sort(), before = names();
  await assert.rejects(L.removeOwnCategories(), /haven’t added/);
  const g = await L.saveGroup({ name: 'Mine' }), personal = store.get(a.cat('Fun')).groupId;
  const pets = await L.saveCategory({ name: 'Pets', groupId: g }), toys = await L.saveCategory({ name: 'Toys', groupId: personal });
  await L.saveGoal({ name: 'Trip', groupId: personal, targetCents: 10000 });
  await a.income(100000); await L.assign('2026-07', pets, 5000); await L.assign('2026-07', toys, 4000);
  await a.spend('Toys', 1500);
  assert.ok(before.includes('Subscriptions'), 'starting over keeps it');
  const full = names(), assign = a.month().toAssign, total = () => a.month().toAssign + [...a.month().cats.values()].reduce((s, c) => s + c.available, 0), money = total();
  const done = await L.removeOwnCategories();
  assert.deepEqual([done.deleted, done.archived], [1, 1]);
  assert.deepEqual(names(), [...before, 'Trip'].sort());
  assert.equal(store.get(g), null, 'the group it left empty is gone');
  assert.equal(store.get(toys).archived, true);
  assert.equal(store.all('Transaction').find(t => t.type === 'expense').categoryId, toys);
  assert.equal(a.month().toAssign, assign + 5000 + 2500);
  assert.equal(total(), money);
  await done.undo();
  assert.deepEqual(names(), full); assert.ok(store.get(g)); assert.equal(a.month().toAssign, assign);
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

test('Church donations holds Tithing first, then Fast offering and any others', async () => {
  const a = await app(), { L, store } = a, G = SS.model.FIXED.tithingGroup, list = () => L.categories({ groupId: G }).map(c => c.name);
  assert.equal(L.groups()[0].name, 'Church donations'); assert.deepEqual(list(), ['Tithing', 'Fast offering']);
  const m = await L.saveCategory({ name: 'Missionary fund', groupId: G });
  await L.reorder(m, -1);
  assert.deepEqual(list(), ['Tithing', 'Missionary fund', 'Fast offering']);
  await L.reorder(m, -1); assert.equal(list()[0], 'Tithing');
  await assert.rejects(L.reorder(SS.model.FIXED.tithing, 1), SS.RuleError);
  await L.removeOwnCategories();
  assert.deepEqual(list(), ['Tithing', 'Fast offering']);
  assert.ok(store.get(G));
});

/* A budget as version 1.8 left it. */
async function before19() {
  const a = await app(), { L, store } = a, G = SS.model.FIXED.tithingGroup;
  store.byId.delete(L.fastCategory().id);
  store.byId.set(G, { ...store.raw(G), name: 'Tithing' }); store.touch();
  return { ...a, G, names: () => L.categories({ groupId: G }).map(c => c.name) };
}
test('an older budget gets Church donations and Fast offering once, unless its group was renamed', async () => {
  const a = await before19(), { L, store, G } = a;
  await L.addLaterStarters();
  assert.equal(store.get(G).name, 'Church donations'); assert.deepEqual(a.names(), ['Tithing', 'Fast offering']);
  await L.saveGroup({ id: G, name: 'Tithing' }); await L.deleteCategory(L.fastCategory().id);
  await L.addLaterStarters();
  assert.equal(store.get(G).name, 'Tithing', 'your own name stays'); assert.deepEqual(a.names(), ['Tithing']);
  assert.equal(L.fastUsual(10000), 0);
});
test('a Church donations group and fast offerings category made by hand move in with Tithing', async () => {
  const a = await before19(), { L, store, G } = a;
  const own = await L.saveGroup({ name: 'Church Donations' }), f = await L.saveCategory({ name: 'Fast Offerings', groupId: own }), o = await L.saveCategory({ name: 'Humanitarian', groupId: own });
  await L.assign('2026-07', f, 1000);
  await L.addLaterStarters();
  assert.deepEqual(a.names().sort(), ['Fast Offerings', 'Humanitarian', 'Tithing']);
  assert.ok(!store.get(own)); assert.equal(L.groups().filter(g => /church/i.test(g.name)).length, 1);
  assert.equal(L.fastCategory().id, f); assert.equal(L.budget.month('2026-07').cats.get(f).assigned, 1000); assert.ok(store.get(o));
});

test('past church payments can be split, and put back', async () => {
  const a = await app(), { L } = a, T = SS.model.FIXED.tithing, F = L.fastCategory().id;
  await a.income(100000, { isPaycheck: true });
  await a.spend('Tithing', 10500); await a.spend('Tithing', 400);
  const given = () => L.budget.tithing('2026', 10).givenYear, spent = () => a.in('Fast offering').spent;
  assert.equal(L.unsplitGifts().length, 1, 'one smaller than the fast offering is left alone');
  const done = await L.splitGifts();
  assert.equal(done.count, 1); assert.equal(given(), 10400); assert.equal(spent(), 500); assert.equal(L.unsplitGifts().length, 0);
  await done.undo();
  assert.equal(given(), 10900); assert.equal(spent(), 0); assert.equal(L.unsplitGifts().length, 1);
  assert.deepEqual(L.giftParts(500, 500).map(p => p.categoryId), [F]); assert.deepEqual(L.giftParts(500, 0).map(p => p.categoryId), [T]);
});

test('fast offerings made in another group move in with Tithing once, even when its group was renamed by hand', async () => {
  const a = await before19(), { L, store, G } = a;
  await L.saveGroup({ id: G, name: 'Church Donations' });
  const other = await L.saveGroup({ name: 'Elsewhere' }), f = await L.saveCategory({ name: 'Fast Offerings', groupId: other });
  await L.addLaterStarters();
  assert.deepEqual(a.names(), ['Tithing', 'Fast Offerings']); assert.equal(store.get(G).name, 'Church Donations');
  await L.saveCategory({ id: f, name: 'Fast Offerings', groupId: other });
  await L.addLaterStarters();
  assert.equal(store.get(f).groupId, other, 'moved back by hand, it stays');
  assert.equal(L.categories().filter(c => /fast/i.test(c.name)).length, 1);
});

test('tithing on a refund isn’t split, and 10% of a paycheck plus the usual amount is', async () => {
  const a = await app(), { L } = a, d = '2026-07-15';
  await a.income(100000, { isPaycheck: true, date: '2026-07-14' }); await a.income(30000, { date: '2026-07-10' });
  assert.equal(L.fastIn(10500, d), 500); assert.equal(L.fastIn(3000, d), 0); assert.equal(L.fastIn(3001, d), 0);
  assert.equal(L.fastIn(3000, '2026-09-01'), 500, 'too long after'); assert.equal(L.fastIn(8000, d), 500); assert.equal(L.fastIn(200, d), 0); assert.equal(L.fastIn(500, d), 500);
  await a.spend('Tithing', 3000); await a.spend('Tithing', 10500);
  assert.deepEqual(L.unsplitGifts().map(t => t.amountCents), [10500]);
});

test('filling in a month: last month’s amounts, usual spending, and undo', async () => {
  const a = await app({ today: '2026-07-15' }), { L } = a, row = (n, m = '2026-07') => L.fillRows(m).find(r => r.name === n);
  await a.income(500000, { date: '2026-01-02' });
  for (const [m, c] of [['01', 100000], ['02', 100000], ['03', 100000], ['04', 300000], ['05', 100000], ['06', 100000]]) await a.spend('Rent or mortgage', c, { date: `2026-${m}-03` });
  await a.spend('Clothing', 40050, { date: '2026-05-09' });
  assert.equal(row('Rent or mortgage').usual, 100000, 'one odd month doesn’t change it');
  assert.equal(row('Clothing').usual, 6700, 'now and then: spread over six months');
  assert.equal(row('Fun').usual, 0); assert.equal(row('Tithing'), undefined);
  await L.assign('2026-07', a.cat('Fun'), 2500);
  const done = await L.assignAll('2026-07', new Map([[a.cat('Fun'), 3000], [a.cat('Clothing'), 6700], [a.cat('Gym'), 0]]));
  assert.equal(done.count, 2); assert.equal(a.in('Fun').assigned, 3000); assert.equal(row('Clothing', '2026-08').last, 6700);
  await done.undo();
  assert.equal(a.in('Fun').assigned, 2500); assert.equal(a.in('Clothing').assigned, 0);
});
