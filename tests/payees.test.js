'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SS, app } = require('./helpers.js');

const buy = (a, date, payee, amountCents, c = 'Fun') => a.spend(c, amountCents, { date, payee });

test('a payee rule beats the last pick, moves with a new choice, and stops with its category', async () => {
  const a = await app(), { L } = a, pet = await L.saveCategory({ name: 'Pets', groupId: a.store.get(a.cat('Fun')).groupId });
  await L.setPayee('Example Shop', { categoryId: a.cat('Health'), always: true });
  await buy(a, '2026-07-10', 'Example Shop', 500);
  assert.equal(L.suggestCategory('example shop'), a.cat('Health'));
  await L.setPayee('EXAMPLE SHOP', { categoryId: pet, always: true });
  assert.equal(L.store.all('Category').filter(c => (c.payees || []).length).length, 1);
  assert.equal(L.payees()[0].rule, pet);
  await L.saveCategory({ id: pet, name: 'Animals' });
  assert.equal(L.ruleFor('Example Shop'), pet, 'renaming keeps it');
  await L.archiveCategory(pet);
  assert.equal(L.suggestCategory('Example Shop'), a.cat('Fun'));
  await L.archiveCategory(pet, false);
  await L.setPayee('Example Shop', { always: false });
  assert.equal(L.ruleFor('Example Shop'), null);
  await assert.rejects(L.setPayee('Example Shop', { always: true }), /Pick a category/);
});

test('an import follows the rule', async () => {
  const a = await app({ today: '2026-07-01' }), S = SS.statements, d = S.read(require('./fixtures/statements.js').card, '2026-07-01');
  d.methodId = a.m.visa;
  await a.L.setPayee('Example Fuel', { categoryId: a.cat('Car repairs'), always: true });
  assert.equal(S.plan(a.L, [d]).find(e => e.payee === 'Example Fuel').as, 'cat:' + a.cat('Car repairs'));
});

test('moving past purchases takes refunds along, leaves splits and money alone, and can be undone', async () => {
  const a = await app(), { L, store } = a;
  await buy(a, '2026-05-10', 'Example Shop', 1000); await buy(a, '2026-06-10', 'example shop', 2000, 'Clothing'); await buy(a, '2026-06-11', 'Other', 700);
  await a.refund('Fun', 300, { date: '2026-06-12', payee: 'Example Shop' });
  await L.saveTransaction({ type: 'expense', date: '2026-06-13', payee: 'Example Shop', amountCents: 900, paymentMethodId: a.m.debit, split: { items: [{ description: '', amountCents: 400, categoryId: a.cat('Fun') }, { description: '', amountCents: 500, categoryId: a.cat('Health') }] } });
  const spent = () => ['2026-05', '2026-06'].map(m => a.month(m).spentTotal), before = spent(), snap = JSON.stringify(store.all('Transaction').map(t => [t.id, t.categoryId, t.splitIds]));
  const p = L.payees().find(x => x.key === 'example shop');
  assert.deepEqual([p.count, p.cents, p.splits, p.cats.size], [4, 3600, 1, 2]);
  const done = await L.setPayee('Example Shop', { categoryId: a.cat('Gym'), move: true });
  assert.equal(done.moved, 3);
  assert.equal(L.movable('Example Shop', a.cat('Gym')).length, 0);
  assert.equal(a.in('Gym', '2026-06').spent, 1700);
  assert.deepEqual(spent(), before);
  await done.undo();
  assert.equal(JSON.stringify(store.all('Transaction').map(t => [t.id, t.categoryId, t.splitIds])), snap);
});

test('repeating charges: monthly, yearly, varying bills and price rises, but not ordinary shopping', async () => {
  const a = await app({ today: '2026-07-15' });
  for (const [m, c] of [['03', 2000], ['04', 2000], ['05', 2000], ['06', 2300]]) await buy(a, `2026-${m}-20`, 'Example AI', c);
  for (const [d, c] of [['2026-04-03', 6000], ['2026-05-04', 9000], ['2026-06-02', 14000], ['2026-07-03', 11000]]) await buy(a, d, 'Example Power', c, 'Utilities');
  await buy(a, '2025-02-08', 'Example Prime', 13900); await buy(a, '2026-02-08', 'Example Prime', 13900);
  for (const [d, c] of [['2026-05-02', 1200], ['2026-05-09', 8000], ['2026-05-31', 4100], ['2026-06-03', 1210], ['2026-06-20', 9900], ['2026-07-01', 5000]]) await buy(a, d, 'Example Market', c, 'Groceries');
  await buy(a, '2026-05-20', 'Example Diner', 1800); await buy(a, '2026-06-20', 'Example Diner', 1900);
  for (const m of ['01', '02', '03']) await buy(a, `2026-${m}-31`.replace('02-31', '02-28'), 'Example Stream', 1500);
  const r = SS.repeating(a.L), get = n => r.active.find(x => x.payee === n);
  assert.deepEqual(r.active.map(x => x.payee).sort(), ['Example AI', 'Example Power', 'Example Prime']);
  assert.deepEqual([get('Example AI').cents, get('Example AI').next, get('Example AI').varies], [2300, '2026-07-20', false]);
  assert.deepEqual([get('Example Power').cents, get('Example Power').varies, get('Example Power').next], [9000, true, '2026-08-03']);
  assert.deepEqual([get('Example Prime').every.key, get('Example Prime').next], ['year', '2027-02-08']);
  assert.equal(r.monthCents, Math.round(2300 + 9000 + 13900 / 12));
  assert.deepEqual(r.quiet.map(x => [x.payee, x.next]), [['Example Stream', null]]);
});

test('a subscription is found even when the same payee gets other purchases', async () => {
  const a = await app({ today: '2026-07-15' });
  for (const m of ['05', '06', '07']) await buy(a, `2026-${m}-05`, 'Example Store', 1499);
  for (const [d, c] of [['2026-05-11', 4200], ['2026-05-29', 8800], ['2026-06-23', 3100]]) await buy(a, d, 'Example Store', c);
  assert.deepEqual(SS.repeating(a.L).active.map(x => [x.payee, x.cents, x.count]), [['Example Store', 1499, 3]]);
});

test('repeating charges: a bill whose first gap was long, but not two alike a year apart at a busy store', async () => {
  const a = await app({ today: '2026-12-28' });
  for (const [d, c] of [['06-10', 5000], ['07-25', 5200], ['08-25', 8000], ['09-24', 8400], ['10-26', 5100], ['11-25', 4700], ['12-26', 4900]]) await buy(a, '2026-' + d, 'Example Power', c, 'Utilities');
  for (const [d, c] of [['2025-12-20', 6000], ['2026-02-08', 400], ['2026-04-11', 1200], ['2026-05-06', 2500], ['2026-08-19', 800], ['2026-12-20', 6050]]) await buy(a, d, 'Example Games', c);
  assert.deepEqual(SS.repeating(a.L).active.map(x => [x.payee, x.cents, x.next]), [['Example Power', 5100, '2027-01-26']]);
});
