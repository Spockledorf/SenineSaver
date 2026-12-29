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
    ['EXAMPLE FUEL #0101\tSPRINGFIELD\tID', 'card', 'Example Fuel'], ['BIGMART MKTPL*CX82Z4IS3 SEATTLE WA', 'card', 'Bigmart Mktpl'], ['BIGMART MKTPL*QQ11AA223 SEATTLE WA', 'card', 'Bigmart Mktpl'],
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
    const gift = t.find(x => /church/i.test(x.payee)), parts = SS.budgetLines(a.store, gift);
    assert.deepEqual(parts.map(l => [a.L.categoryName(l.categoryId), l.cents]), [['Tithing', 12000]], 'exactly 10% of the paycheck, so no fast offering');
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
  for (const x of [a, b]) assert.deepEqual(x.txs().map(t => [t.payee, t.amountCents]).sort(), [['Interest Deposit', 1425], ['Starting money', 500000]]);
  assert.equal(S.accountFor(a.L, S.read(fake.savings, '2026-07-01')), 'none');
});

test('a problem partway through saves nothing', async () => {
  const a = await setUp(), docs = a.docs('card'), es = a.fill(S.plan(a.L, docs));
  es[es.length - 1].as = 'cat:' + SS.ids.uuid();
  const before = JSON.stringify(a.store.snapshot());
  await assert.rejects(S.apply(a.L, docs, es), SS.RuleError);
  assert.equal(JSON.stringify(a.store.snapshot()), before);
});

test('debit card purchases can go under their own payment method, and it’s remembered', async () => {
  const a = await setUp(), { L } = a;
  const ach = await L.saveMethod({ name: 'Bank account', kind: 'ach' });
  const lines = ['EXAMPLE BANK', 'CHECKING - XXXXXX5555', 'Statement Dates 06/01/26 to 06/30/26', 'Previous Balance\t$500.00', 'Ending Balance\t$380.00', 'Electronic withdrawals',
    '06/02 EXAMPLE POWER CO. BILL WEB\t$60.00', '06/03 DEBIT CARD PURCHASE EXAMPLE TOYS\t$20.00', 'Debit card purchases', '06/04 EXAMPLE CLOTHING\t$30.00', 'Other withdrawals', '06/05 EXAMPLE WATER\t$10.00'];
  const read = () => { const d = S.read(lines, '2026-07-01'); d.methodId = ach; d.debitId = S.debitFor(L, d); return d; };
  const d = read();
  assert.equal(d.off, 0);
  assert.deepEqual(d.rows.map(r => !!r.card), [false, true, true, false]);
  assert.equal(d.debitId, a.bank, 'the only debit card is suggested');
  const es = a.fill(S.plan(L, [d]).filter(e => !e.opening));
  assert.ok(es.every(e => e.as.startsWith('cat:')), 'a debit card purchase isn’t taken for a card payment');
  const before = a.money('2026-07');
  await S.apply(L, [d], es);
  const by = Object.fromEntries(a.txs().map(t => [t.amountCents, t.paymentMethodId]));
  assert.deepEqual([by[6000], by[2000], by[3000], by[1000]], [ach, a.bank, a.bank, ach]);
  assert.equal(before - a.money('2026-07'), 12000, 'both spend the same money');
  assert.equal(read().debitId, a.bank);
  assert.equal(S.accountFor(L, read()), ach);
});

test('without a debit card picked, everything stays under the account; a choice by hand wins', async () => {
  const a = await setUp(), d = a.docs('checking')[0];
  assert.equal(S.debitFor(a.L, d), '', 'the account is itself the debit card');
  const card = await a.L.saveMethod({ name: 'Other debit', kind: 'debit' });
  const first = S.plan(a.L, [d]).find(e => e.payee.startsWith('Example Gym'));
  d.debitId = card;
  const es = a.fill(S.plan(a.L, [d], new Map(), new Map([[first.id, true]])));
  await S.apply(a.L, [d], es);
  assert.deepEqual(a.txs().filter(t => t.type === 'expense').map(t => t.paymentMethodId === card), a.txs().filter(t => t.type === 'expense').map(t => t.id === first.id));
});

test('what a card already owed goes to Card balance, which is made once and only when used', async () => {
  const a = await setUp(), { L } = a, live = () => L.categories().filter(c => c.name === 'Card balance');
  const docs = a.docs('card'), es = S.plan(L, docs), id = S.balanceCategory(L).id;
  assert.equal(es.find(e => e.opening).as, 'cat:' + id);
  assert.equal(live().length, 0, 'only looking makes nothing');
  const done = await a.add(docs);
  assert.equal(live().length, 1);
  assert.equal(L.store.get(live()[0].groupId).name, 'Credit cards');
  assert.equal(a.txs().find(t => /^Balance before/.test(t.payee)).categoryId, id);
  assert.equal(L.card(a.visa).owedCents, docs[0].closing);
  await done.undo();
  assert.equal(live().length, 0);
  await L.saveCategory({ name: 'card balance', groupId: L.store.get(a.cat('Fun')).groupId });
  assert.equal(S.balanceCategory(L).name, 'card balance', 'one you made yourself is used');
});

test('undoing and adding a card again brings Card balance back', async () => {
  const a = await setUp(), done = await a.add(a.docs('card'));
  await done.undo();
  const docs = a.docs('card'), es = S.plan(a.L, docs), o = es.find(e => e.opening);
  assert.equal(o.as, 'cat:' + S.balanceCategory(a.L).id);
  await S.apply(a.L, docs, es.map(e => (e === o ? e : { ...e, as: 'skip' })));
  assert.equal(a.L.categories().filter(c => c.name === 'Card balance').length, 1);
});

test('an account whose statement shows no debit card purchases starts as No card', async () => {
  const a = await setUp(), ach = await a.L.saveMethod({ name: 'Bank account', kind: 'ach' }), d = a.docs('checking')[0];
  d.methodId = ach;
  assert.equal(S.debitFor(a.L, d), '');
});

test('Claude and Prime are suggested as Subscriptions, but ordinary Amazon orders aren’t', async () => {
  const a = await setUp(), d = a.docs('card')[0], row = (text, i) => ({ date: '2026-06-10', text, cents: 1000 + i, out: true });
  d.opening = 0; d.rows = ['CLAUDE.AI SUBSCRIPTION ANTHROPIC.COM CA', 'ANTHROPIC SAN FRANCISCO CA', 'AMAZON PRIME*AB12CD34E SEATTLE WA', 'AMAZON MKTPL*CX82Z4IS3 SEATTLE WA', 'EXAMPLE GYM'].map(row);
  assert.deepEqual(S.plan(a.L, [d]).map(e => (e.as ? a.L.categoryName(e.as.slice(4)) : '')), ['Subscriptions', 'Subscriptions', 'Subscriptions', '', 'Gym']);
});

test('clearing everything and importing again leaves exactly what the statements say', async () => {
  const a = await setUp(), { L, store } = a;
  await L.saveTransaction({ type: 'income', date: '2026-07-01', payee: 'Starting money', amountCents: 123456, isPaycheck: false });
  await a.add(a.docs('checking', 'card', 'savings'));
  await L.assign('2026-07', a.cat('Fun'), 5000);
  await L.setPayee('Example Fuel', { categoryId: a.cat('Car repairs'), always: true });
  const before = store.all('Transaction').length, cats = L.categories().length;
  const done = await L.clearTransactions({ assigned: true });
  assert.equal(done.count, before); assert.equal(a.txs().length, 0);
  assert.equal(a.money('2026-07'), 0); assert.equal(L.budget.month('2026-07').toAssign, 0);
  assert.equal(L.categories().length, cats); assert.equal(L.methods().length, 2);
  await assert.rejects(L.clearTransactions(), /no transactions/);

  const docs = a.docs('checking', 'card', 'savings'), es = a.fill(S.plan(L, docs));
  assert.ok(!es.some(e => /before/.test(e.why || '')), 'cleared ones aren’t held back');
  assert.equal(es.find(e => e.payee === 'Example Fuel').as, 'cat:' + a.cat('Car repairs'), 'payee rules stay');
  assert.deepEqual(es.filter(e => e.opening && !e.out).map(e => [e.payee, e.cents, e.as]).sort(), [['Starting money', 200000, 'income'], ['Starting money', 500000, 'income']]);
  await S.apply(L, docs, es);
  const [chk, crd, sav] = docs.map(d => d.closing);
  assert.equal(a.money('2026-07'), chk + sav - crd);
  assert.equal(L.card(a.visa).owedCents, crd);
  assert.equal(S.plan(L, docs).filter(e => e.as !== 'skip').length, 0, 'importing again adds nothing');
});

test('clearing can be undone; one deleted by itself stays left out of imports until everything is cleared', async () => {
  const a = await setUp(), { L } = a;
  await a.add(a.docs('card'));
  const list = () => a.txs().map(t => [t.id, t.categoryId, t.amountCents]).sort(), full = list();
  await (await L.clearTransactions()).undo();
  assert.deepEqual(list(), full);
  const fuel = a.txs().find(t => t.payee === 'Example Fuel');
  await L.deleteTransaction(fuel.id);
  assert.match(S.plan(L, a.docs('card')).find(e => e.id === fuel.id).why, /deleted/);
  await L.clearTransactions();
  await a.add(a.docs('card'));
  assert.deepEqual(list(), full, 'a fresh start has everything');
  const diner = a.txs().find(t => t.payee === 'Example Diner');
  await L.deleteTransaction(diner.id);
  assert.match(S.plan(L, a.docs('card')).find(e => e.id === diner.id).why, /deleted/);
});

test('starting money moves back to an older statement, and isn’t added when it was entered by hand', async () => {
  const a = await setUp(), ach = await a.L.saveMethod({ name: 'Bank account', kind: 'ach' });
  const doc = (from, to, open, close, row) => { const d = S.read(['EXAMPLE BANK', 'CHECKING - XXXXXX7777', `Statement Dates ${from} to ${to}`, `Previous Balance\t$${open}`, `Ending Balance\t$${close}`, row], '2026-07-01'); d.methodId = ach; return d; };
  const june = () => doc('06/01/26', '06/30/26', '500.00', '440.00', '06/02 EXAMPLE POWER CO\t-$60.00'), may = () => doc('05/01/26', '05/31/26', '700.00', '500.00', '05/12 EXAMPLE CLOTHING\t-$200.00');
  const start = () => a.txs().filter(t => t.payee === 'Starting money').map(t => [t.date, t.amountCents]);
  await a.add([june()]);
  assert.deepEqual(start(), [['2026-06-01', 50000]]);
  await a.add([may()]);
  assert.deepEqual(start(), [['2026-05-01', 70000]]);
  assert.equal(a.money('2026-07'), 44000);
  await a.L.clearTransactions();
  await a.add([june(), may()]);
  assert.deepEqual(start(), [['2026-05-01', 70000]]); assert.equal(a.money('2026-07'), 44000);
  await a.L.clearTransactions();
  await a.L.saveTransaction({ type: 'income', date: '2026-07-01', payee: 'Starting money', amountCents: 44000, isPaycheck: false });
  assert.equal(S.plan(a.L, [june()]).some(e => e.opening), false);
});

test('an import that was undone can be added again, even after a clear', async () => {
  const a = await setUp(), ids = () => a.txs().map(t => t.id).sort();
  await (await a.add(a.docs('card', 'checking'))).undo();
  assert.equal(a.txs().length, 0);
  assert.equal(a.L.clearable().length, 0);
  assert.ok(!S.plan(a.L, a.docs('card')).some(e => /deleted/.test(e.why || '')));
  await a.add(a.docs('card', 'checking'));
  const full = ids();
  for (const t of a.txs()) await a.L.deleteTransaction(t.id);
  assert.equal((await a.L.clearTransactions()).count, 0, 'only ones deleted earlier were left');
  await a.add(a.docs('card', 'checking'));
  assert.deepEqual(ids(), full);
});

test('a box printed beside the list doesn’t change or hide its transactions', () => {
  const d = S.read(fake.cardBeside, '2026-07-01');
  assert.equal(d.off, 0);
  assert.deepEqual(d.rows.map(r => [r.cents, r.out]), [[6000, false], [2500, false], [1500, false], [2000, true], [2500, true]]);
  assert.equal(S.nameOf(d.rows[3].text, 'card'), 'Example Fuel');
  assert.ok(d.rows.every(r => fake.cardBeside[r.line].includes(r.text.split('\t')[0])), 'each row knows its line');
});

test('a line it can’t read doesn’t bring the box beside the list back in', () => {
  const list = fake.cardBeside.map(l => l.replace(/^06\/20\t06\/20/, 'June 20th')), d = S.read(list, '2026-07-01');
  assert.equal(d.off, 2500);
  assert.deepEqual(d.rows.map(r => r.cents), [6000, 2500, 1500, 2000]);
});

test('numbers corrected by hand: change, add, remove, fix a balance, and it’s still recognized later', async () => {
  const a = await setUp(), read = () => { const d = S.read(fake.card, '2026-07-01'); d.methodId = a.visa; return d; }, d = read();
  const i = d.rows.findIndex(r => r.cents === 3110 && r.out), r = d.rows[i], id = S.plan(a.L, [d]).find(e => e.row === i).id;
  S.fixRow(d, i, { date: '2026-06-01', payee: 'Corner Fuel', cents: 3000, out: true });
  assert.equal(d.off, 110);
  const e = S.plan(a.L, [d]).find(x => x.id === id);
  assert.deepEqual([e.payee, e.cents, e.date], ['Corner Fuel', 3000, '2026-06-01'], 'same entry, new numbers');
  S.fixRow(d, null, { date: '2026-06-02', payee: 'Example Kiosk', cents: 110, out: true });
  assert.equal(d.off, 0);
  S.removeRow(d, d.rows.length - 1); assert.equal(d.off, 110);
  assert.ok(!S.plan(a.L, [d]).some(x => x.payee === 'Example Kiosk'));
  S.fixBalances(d, d.opening, d.closing - 110); assert.equal(d.off, 0);
  assert.throws(() => S.fixRow(d, i, { date: '', payee: 'x', cents: 5, out: true }), /date/);
  assert.throws(() => S.fixRow(d, i, { date: r.date, payee: 'x', cents: 0, out: true }), /above/);
  await a.add([d]);
  assert.equal(a.L.card(a.visa).owedCents, d.closing);
  assert.equal(a.txs().find(t => t.id === id).amountCents, 3000);
  assert.equal(S.plan(a.L, [read()]).filter(x => x.as !== 'skip').length, 0, 'reading the same PDF again adds nothing');
});

test('a church payment is split into tithing and fast offering, and the split can be changed or turned off', async () => {
  const a = await setUp(), { L } = a, T = SS.model.FIXED.tithing, F = L.fastCategory().id;
  const withFast = () => { const ds = a.docs('checking'); ds[0].rows.find(r => /church/i.test(r.text)).cents += 500; return ds; };
  const plan = (...x) => S.plan(L, withFast(), ...x), church = es => es.find(e => /church/i.test(e.payee));
  const e = church(plan());
  assert.deepEqual([e.as, e.fast], ['gift', 500]);
  assert.equal(church(plan(new Map([[e.id, 'gift']]), new Map(), new Map([[e.id, 1000]]))).fast, 1000, 'a changed amount is kept');
  assert.equal(church(plan(new Map(), new Map(), new Map([[e.id, 9e6]]))).fast, e.cents, 'never more than the payment');
  await L.saveSettings({ fastOfferingCents: 0 });
  assert.equal(church(plan()).as, 'cat:' + T);
  await assert.rejects(L.saveSettings({ fastOfferingCents: NaN }), SS.RuleError);
  await L.saveSettings({ fastOfferingCents: 1000 });
  const docs = withFast(), es = a.fill(S.plan(L, docs)), done = await S.apply(L, docs, es);
  const tx = a.txs().find(t => t.id === e.id);
  assert.deepEqual(SS.budgetLines(a.store, tx).map(l => [l.categoryId, l.cents]), [[T, e.cents - 1000], [F, 1000]]);
  assert.equal(L.budget.tithing('2026', 10).givenYear, e.cents - 1000, 'only the tithing part counts');
  await done.undo(); assert.equal(a.txs().length, 0); assert.equal(a.store.all('Split').length, 0);
  await L.saveSettings({ fastOfferingCents: e.cents });
  assert.equal(church(plan()).as, 'cat:' + F, 'a payment that’s only the usual fast offering');
  await L.archiveCategory(F);
  assert.equal(church(plan()).as, 'cat:' + T, 'no Fast offering category, no split');
});

test('a university is tuition, even when its name on the statement has Internet in it', async () => {
  const a = await setUp(), { L } = a, name = 'EXAMPLE UNIVERSITY INTERNET';
  const doc = () => { const d = S.read(['EXAMPLE BANK', 'CHECKING - XXXXXX7777', 'Statement Dates 06/01/26 to 06/30/26', 'Previous Balance\t$500.00', 'Ending Balance\t$440.00', '06/02 ' + name + '\t-$60.00'], '2026-07-01'); d.methodId = L.methods()[0].id; return d; };
  const as = () => S.plan(L, [doc()]).find(e => !e.opening).as;
  assert.equal(as(), '', 'no Tuition category to put it in');
  const g = await L.saveGroup({ name: 'Education' }), t = await L.saveCategory({ name: 'Tuition', groupId: g });
  assert.equal(as(), 'cat:' + t);
});
