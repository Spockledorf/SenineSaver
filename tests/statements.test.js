'use strict';
/* Every bank, person and amount here is made up. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SS, app } = require('./helpers.js');
const S = SS.statements;
const fake = require('./fixtures/statements.js');

const setUp = async (opt = {}) => {
  const a = await app({ today: '2026-07-01', methods: false, ...opt });
  a.visa = await a.L.saveMethod({ name: 'Example Visa', kind: 'credit' });
  a.bank = await a.L.saveMethod({ name: 'Checking', kind: 'debit' });
  a.docs = (...names) => names.map(n => { const d = S.read(fake[n], '2026-07-01'); d.methodId = d.kind === 'card' ? a.visa : n === 'savings' ? 'none' : a.bank; return d; });
  a.fill = es => { for (const e of es) if (!e.as) e.as = 'cat:' + a.cat('Fun'); return es; };
  a.add = async (docs, o) => S.apply(a.L, docs, a.fill(S.plan(a.L, docs)), o);
  a.txs = () => a.store.all('Transaction');
  a.money = m => { const b = a.L.budget.month(m); return b.toAssign + [...b.cats.values()].reduce((s, c) => s + c.available, 0); };
  return a;
};
const by = (es, payee, cents) => es.find(e => e.payee === payee && (!cents || e.cents === cents));

test('four kinds of layout are read and add up to their closing balance', () => {
  for (const [name, kind, last4, count] of [['card', 'card', '1111', 8], ['cardWords', 'card', '4444', 5], ['checking', 'bank', '2222', 9], ['savings', 'bank', '3333', 2]]) {
    const d = S.read(fake[name], '2026-07-01');
    assert.equal(d.off, 0, name);
    assert.deepEqual([d.kind, d.last4, d.rows.length], [kind, last4, count], name);
  }
});

test('dates without a year land in the right one, and money in and out is told apart', () => {
  const d = S.read(fake.newYear, '2026-02-01');
  assert.deepEqual(d.rows.map(r => r.date), ['2025-12-30', '2026-01-04']);
  const c = S.read(fake.checking, '2026-07-01');
  assert.deepEqual(c.rows.filter(r => !r.out).map(r => r.cents), [120000, 4000]);
});

test('a line that was misread or left out shows up as a difference', () => {
  assert.equal(S.read(fake.card.filter(l => !l.includes('EXAMPLE DINER')), '2026-07-01').off, 1850);
  assert.equal(S.read(fake.card.filter(l => !/new balance/i.test(l)), '2026-07-01').off, null);
  assert.throws(() => S.read(['Nothing to see here'], '2026-07-01'), /No transactions were found/);
  assert.throws(() => S.read([], '2026-07-01'), /picture of a statement/);
});

test('payees come out clean and the same each time', () => {
  for (const [text, kind, name] of [
    ['EXAMPLE FUEL #1343\tSPRINGFIELD\tID', 'card', 'Example Fuel'], ['BIGMART MKTPL*CX82Z4IS3 SEATTLE WA', 'card', 'Bigmart Mktpl'], ['BIGMART MKTPL*QQ11AA223 SEATTLE WA', 'card', 'Bigmart Mktpl'],
    ['SQ *JOE\'S CAFE', 'card', 'Joe\'s Cafe'], ['EXAMPLE PARTS 3835 BOISE ID', 'card', 'Example Parts'], ['zel* PATSMITH ABCD22XP2ZPL', 'bank', 'Zelle Patsmith'], ['EXAMPLE POWER CO. BILL WEB PAT SMITH 5561500', 'bank', 'Example Power Co. Bill'],
  ]) assert.equal(S.nameOf(text, kind), name);
});

test('importing a card: purchases, a refund, payoffs, and what is owed matches the statement', async () => {
  const a = await setUp(), docs = a.docs('card'), es = S.plan(a.L, docs);
  assert.ok(es[0].opening && es[0].cents === 10000, 'what was owed before is one of the entries');
  assert.equal(by(es, 'Example Fuel').as, 'cat:' + a.cat('Fuel'));
  assert.equal(by(es, 'Bigmart Mktpl').as, '');
  await assert.rejects(S.apply(a.L, docs, es), e => e instanceof SS.RuleError && /still need a category/.test(e.message));
  assert.equal(a.txs().length, 0);
  await a.add(docs);
  const s = a.L.card(a.visa, { today: '2026-07-01' });
  assert.equal(s.owedCents - s.creditCents, docs[0].closing);
  assert.equal(a.txs().filter(t => t.type === 'refund').length, 1);
  assert.equal(S.plan(a.L, docs).filter(e => e.as !== 'skip').length, 0, 'importing it again adds nothing');
  assert.equal(S.accountFor(a.L, S.read(fake.card, '2026-07-01')), a.visa, 'the card is remembered');
});

test('card payments and transfers are counted once across statements, in either order', async () => {
  for (const order of [['checking', 'card', 'savings'], ['card'], ['checking']]) {
    const a = await setUp();
    await a.add(a.docs(...order));
    if (order.length === 1) await a.add(a.docs(order[0] === 'card' ? 'checking' : 'card'));
    const t = a.txs();
    assert.equal(t.filter(x => x.type === 'cardPayoff').length, 2, order.join());
    assert.equal(t.filter(x => x.type === 'income' && x.isPaycheck).length, 1);
    assert.ok(!t.some(x => /transfer/i.test(x.payee)));
    assert.equal(a.L.card(a.visa).owedCents, a.docs('card')[0].closing, order.join());
    assert.equal(t.find(x => x.isPaycheck).tithingCents, 12000);
    assert.equal(t.find(x => /church/i.test(x.payee)).categoryId, SS.model.FIXED.tithing);
  }
});

test('purchases already typed in are spotted, and two equal ones on a statement both count', async () => {
  const a = await setUp();
  await a.L.saveTransaction({ type: 'expense', date: '2026-06-05', payee: 'Diner with Sam', amountCents: 1850, paymentMethodId: a.visa, categoryId: a.cat('Eating out') });
  const es = S.plan(a.L, a.docs('card')), hit = es.find(e => e.cents === 1850);
  assert.equal(hit.as, 'skip'); assert.match(hit.why, /Diner with Sam/);
  assert.equal(es.filter(e => e.cents === 700 && e.as !== 'skip').length, 2);
  assert.equal(new Set(es.map(e => e.id)).size, es.length);
});

test('a renamed payee and a changed category are remembered for the next statement', async () => {
  const a = await setUp();
  await a.add(a.docs('card'));
  const t = a.txs().find(x => x.payee === 'Example Diner');
  await a.L.saveTransaction({ ...t, payee: 'The Diner', categoryId: a.cat('Fun') });
  const d = S.read(fake.card.map(l => l.replace('EXAMPLE DINER\tSPRINGFIELD\tID\t$18.50', 'EXAMPLE DINER\tSHELBYVILLE\tID\t$21.00')), '2026-07-01');
  d.methodId = a.visa;
  const e = S.plan(a.L, [d]).find(x => x.cents === 2100);
  assert.equal(e.payee, 'The Diner'); assert.equal(e.as, 'cat:' + a.cat('Fun'));
  await a.L.deleteTransaction(t.id);
  assert.match(S.plan(a.L, a.docs('card')).find(x => x.id === t.id).why, /deleted/);
});

test('transactions from before the starting money move it back instead of counting twice', async () => {
  const a = await setUp();
  await a.L.saveTransaction({ type: 'income', date: '2026-07-01', payee: 'Starting money', amountCents: 500000, isPaycheck: false });
  const docs = a.docs('checking', 'card'), es = a.fill(S.plan(a.L, docs)), b = S.earlier(a.L, docs, es);
  assert.equal(b.amountCents, 500000 - (docs[0].closing - docs[0].opening) - 20000, 'the transfer out isn’t spending');
  const r = await S.apply(a.L, docs, es);
  const start = a.txs().filter(t => t.payee === 'Starting money');
  assert.equal(start.length, 1); assert.equal(start[0].amountCents, b.amountCents); assert.ok(start[0].date <= '2026-06-01');
  assert.equal(a.money('2026-07'), 500000 - docs[1].closing, 'the total is the same, less what’s still owed on the card');
  await r.undo();
  assert.deepEqual(a.txs().map(t => [t.payee, t.date, t.amountCents]), [['Starting money', '2026-07-01', 500000]]);

  await assert.rejects(a.add(a.docs('checking', 'card'), { before: 'skip' }), /nothing to add/);
});

test('adding an older statement later replaces the lump it was counted as', async () => {
  const a = await setUp();
  await a.add(a.docs('card'));
  assert.equal(a.txs().filter(t => t.importKey === 'balance before statement').length, 1);
  await a.add(a.docs('cardBefore'));
  const lumps = a.txs().filter(t => t.importKey === 'balance before statement');
  assert.deepEqual(lumps.map(t => t.amountCents), [2500]);
  assert.equal(a.L.card(a.visa).owedCents, a.docs('card')[0].closing);
});

test('the same statement imported on two devices before syncing ends up in there once', async () => {
  const a = await setUp(), b = await setUp();
  await b.store.merge(a.store.snapshot());
  const add = async x => { const d = S.read(fake.savings, '2026-07-01'); d.methodId = 'none'; await x.add([d]); };
  await add(a); await add(b);
  await b.store.merge(a.store.snapshot()); await a.store.merge(b.store.snapshot());
  assert.equal(a.txs().length, 1); assert.equal(b.txs().length, 1);
  assert.equal(S.accountFor(a.L, S.read(fake.savings, '2026-07-01')), 'none');
});

test('a problem partway through saves nothing', async () => {
  const a = await setUp(), docs = a.docs('card'), es = a.fill(S.plan(a.L, docs));
  es[es.length - 1].as = 'cat:' + SS.ids.uuid();
  const before = JSON.stringify(a.store.snapshot());
  await assert.rejects(S.apply(a.L, docs, es), SS.RuleError);
  assert.equal(JSON.stringify(a.store.snapshot()), before);
});
