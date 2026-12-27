'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SS, app } = require('./helpers.js');

async function full() {
  const a = await app();
  await a.income(200000, { isPaycheck: true });
  await a.L.assign('2026-07', a.cat('Groceries'), 30000);
  await a.spend('Fun', 1000, { split: { items: [{ description: 'x', amountCents: 400, categoryId: a.cat('Fun') }, { description: 'y', amountCents: 600, categoryId: a.cat('Fuel') }] } });
  const t = await a.spend('Fuel', 900, { paymentMethodId: a.m.visa });
  await a.payoff(900);
  await a.L.deleteTransaction((await a.spend('Fuel', 1)).id);
  await a.L.saveGoal({ name: 'Trip', groupId: a.L.groups()[1].id, targetCents: 5000 });
  await a.L.saveSettings({ setupDone: true, tithingRatePercent: 12.5 });
  return { a, t };
}

test('export then import on a clean install restores every record', async () => {
  const { a } = await full();
  const text = JSON.stringify(SS.backup.make(a.store));
  const store = await new SS.Store(new SS.MemoryDB()).open();
  const L = new SS.Ledger(store); await L.ensureBuiltins();
  await SS.backup.combine(store, SS.backup.read(text));
  assert.deepEqual(store.snapshot(), a.store.snapshot());
  assert.equal(L.budget.month('2026-07').toAssign, a.month().toAssign);
  /* and it's really in the database, not only in memory */
  assert.deepEqual((await store.db.load()).length, a.store.snapshot().length);
});

test('replacing puts everything back as it was, and keeps doing so after a sync', async () => {
  const { a, t } = await full();
  const b = SS.backup.read(JSON.stringify(SS.backup.make(a.store)));
  const before = a.month();
  await a.L.deleteTransaction(t.id);
  await a.spend('Fun', 777);
  const other = a.store.snapshot().map(r => ({ ...r }));   // what a synced device has
  await SS.backup.replace(a.store, b);
  assert.deepEqual(a.month(), before);
  await a.store.merge(other);
  assert.deepEqual(a.month(), before);
});

test('files that aren’t sound backups change nothing', () => {
  assert.throws(() => SS.backup.read('nope'), SS.BadData);
  assert.throws(() => SS.backup.read('{}'), SS.BadData);
  assert.throws(() => SS.backup.read(JSON.stringify({ app: 'seninesaver-backup', v: 1, records: [{ rec: 'Transaction' }] })), /damaged/);
  assert.throws(() => SS.backup.read(JSON.stringify({ app: 'seninesaver-backup', v: 2, records: [] })), /newer version/);
});
