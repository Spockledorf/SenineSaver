'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SS, app } = require('./helpers.js');
const total = l => l.reduce((a, b) => a + b, 0);

test('a $23.47 receipt with tax over three categories adds up to exactly $23.47', async () => {
  const a = await app();
  const item = (c, amountCents) => ({ description: c, amountCents, categoryId: a.cat(c) });
  const t = await a.spend('Groceries', 2347, { split: { items: [item('Groceries', 1099), item('Clothing', 600), item('Fun', 499)], taxCents: 149 } });
  const parts = ['Groceries', 'Clothing', 'Fun'].map(c => a.in(c).spent);
  assert.equal(total(parts), 2347);
  assert.deepEqual(parts, [1173, 641, 533]);
  assert.equal(t.categoryId, null);
  assert.equal(a.L.receipt(t).items.length, 3);
});

test('spreading always adds up, whatever the numbers', () => {
  let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 3000; i++) {
    const w = Array.from({ length: 1 + rnd(6) }, () => rnd(5000)), t = rnd(20000) - 10000;
    assert.equal(total(SS.money.spread(t, w)), t);
  }
  assert.deepEqual(SS.money.spread(-100, [1, 1, 1]), [-34, -33, -33]);
});

test('a split can’t be saved when the items don’t add up to the total', async () => {
  const a = await app();
  const split = { items: [{ description: 'x', amountCents: 1000, categoryId: a.cat('Fun') }, { description: 'y', amountCents: 500, categoryId: a.cat('Fuel') }], taxCents: 100, discountCents: 50 };
  await assert.rejects(a.spend('Fun', 1600, { split }), /short of the total/);
  await assert.rejects(a.spend('Fun', 1500, { split }), /over the total/);
  assert.equal(a.store.all('Transaction').length, 0);
  await a.spend('Fun', 1550, { split });
  assert.equal(a.in('Fun').spent + a.in('Fuel').spent, 1550);
});

test('a split can be changed and turned off', async () => {
  const a = await app();
  const items = (x, y) => ({ items: [{ description: 'x', amountCents: x, categoryId: a.cat('Fun') }, { description: 'y', amountCents: y, categoryId: a.cat('Fuel') }] });
  const t = await a.spend('Fun', 1000, { split: items(400, 600) });
  await a.L.saveTransaction({ ...t, amountCents: 1200, split: items(500, 700) });
  assert.deepEqual([a.in('Fun').spent, a.in('Fuel').spent], [500, 700]);
  assert.equal(a.L.receipt(a.store.get(t.id)).items.length, 2);
  await a.L.saveTransaction({ ...a.store.get(t.id), categoryId: a.cat('Fun'), split: null });
  assert.deepEqual([a.in('Fun').spent, a.in('Fuel').spent], [1200, 0]);
  await a.L.deleteTransaction(t.id);
  assert.equal(a.in('Fun').spent, 0);
  assert.equal(a.store.all('ReceiptItem').length + a.store.all('Receipt').length + a.store.all('Split').length, 0);
});

test('a split refund gives back to each category', async () => {
  const a = await app();
  await a.refund('Fun', 900, { split: { items: [{ description: 'x', amountCents: 400, categoryId: a.cat('Fun') }, { description: 'y', amountCents: 500, categoryId: a.cat('Fuel') }] } });
  assert.deepEqual([a.in('Fun').available, a.in('Fuel').available], [400, 500]);
});
