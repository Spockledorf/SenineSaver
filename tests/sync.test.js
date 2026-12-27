'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SS, app } = require('./helpers.js');
const { mockGitHub } = require('./mock-github.js');

const PASS = 'correct horse battery staple';
/* The key takes a while to derive on purpose, so each test makes as few as it can. */
async function device(gh, opt = {}) {
  const a = await app(opt);
  a.sync = new SS.Sync({ store: a.store, secrets: new SS.BrowserSecrets(a.store.db), api: gh.url });
  a.join = async (o = {}) => a.sync.connect({ found: await a.sync.look('good'), passphrase: PASS, remember: true, ...o });
  return a;
}
const ids = a => a.store.all('Transaction').map(t => t.payee).sort();

test('encrypting then decrypting returns the same data; a wrong passphrase fails cleanly', async () => {
  const c = SS.crypt, kdf = c.newKdf(), key = await c.deriveKey(PASS, kdf);
  const data = { records: [{ a: 'Café ☕', n: 12346, deep: [1, null, { x: true }] }] };
  const one = await c.seal(data, key, kdf), two = await c.seal(data, key, kdf);
  assert.deepEqual(await c.open(one, key), data);
  assert.notEqual(one.iv, two.iv);
  assert.equal(Buffer.from(one.iv, 'base64').length, 12);
  assert.ok(one.kdf.iter >= 600000);
  await assert.rejects(c.open(one, await c.deriveKey('wrong', kdf)), e => e instanceof SS.WrongPassphrase && /passphrase didn’t open/.test(e.message));
  await assert.rejects(c.open({ ...one, zip: 'none' }, key), SS.WrongPassphrase, 'a changed header is refused');
  await assert.rejects(c.open({ ...one, kdf: { ...kdf, iter: 1000 } }, key), SS.BadData, 'a weakened header is refused');
});

test('two devices sync, and nothing readable reaches GitHub', async t => {
  const gh = await mockGitHub(); t.after(gh.close);
  const a = await device(gh), b = await device(gh, { methods: false });
  await a.spend('Groceries', 5000, { payee: 'Corner Market' });
  await a.join();
  await b.join();
  assert.deepEqual(ids(b), ['Corner Market']);
  assert.equal(b.in('Groceries').spent, 5000);
  assert.equal(gh.gists.size, 1);
  for (const r of gh.log) for (const secret of ['Corner Market', 'Groceries', PASS]) assert.ok(!r.body.includes(secret));
  assert.ok(gh.log.every(r => !r.body.includes('good')), 'the token is only ever in the header');

  /* Different records: both changes are kept. */
  await a.spend('Fuel', 100, { payee: 'A' });
  await b.spend('Fun', 200, { payee: 'B', paymentMethodId: a.m.cash });
  await a.sync.now(); await b.sync.now(); await a.sync.now();
  assert.deepEqual(ids(a), ['A', 'B', 'Corner Market']);
  assert.deepEqual(ids(b), ids(a));

  /* The same record: the newer edit is kept on both. */
  const tx = a.store.all('Transaction').find(x => x.payee === 'A');
  b.clock.now = a.clock.now + 60000;
  await b.L.saveTransaction({ ...b.store.get(tx.id), payee: 'newer' });
  await a.L.saveTransaction({ ...tx, payee: 'older' });
  await b.sync.now(); await a.sync.now(); await b.sync.now();
  assert.equal(a.store.get(tx.id).payee, 'newer');
  assert.equal(b.store.get(tx.id).payee, 'newer');

  /* Deletions carry over. */
  await a.L.deleteTransaction(tx.id);
  await a.sync.now(); await b.sync.now();
  assert.equal(b.store.get(tx.id), null);

  /* With nothing new, nothing is uploaded. */
  const n = gh.log.length; await a.sync.now();
  assert.ok(gh.log.slice(n).every(r => r.method === 'GET'));
});

test('paychecks saved on two devices before syncing both keep their tithing', async t => {
  const gh = await mockGitHub(); t.after(gh.close);
  const a = await device(gh), b = await device(gh, { methods: false });
  await a.join(); await b.join();
  await a.income(100000, { isPaycheck: true });
  await b.income(200000, { isPaycheck: true });
  await a.L.assign('2026-07', a.cat('Fuel'), 100); await b.L.assign('2026-07', b.cat('Fuel'), 300);
  await a.sync.now(); await b.sync.now(); await a.sync.now();
  for (const d of [a, b]) assert.equal(d.in('Tithing').assigned, 30000);
  assert.equal(a.in('Fuel').assigned, b.in('Fuel').assigned, 'one assignment, not two added together');
});

test('a split edited on two devices still adds up after syncing', async t => {
  const gh = await mockGitHub(); t.after(gh.close);
  const a = await device(gh), b = await device(gh, { methods: false });
  const parts = (...p) => ({ items: p.map(([c, amountCents]) => ({ description: c, amountCents, categoryId: a.cat(c) })) });
  const tx = await a.spend('Fun', 1000, { split: parts(['Fun', 400], ['Fuel', 600]) });
  await a.join(); await b.join();
  await a.L.saveTransaction({ ...tx, amountCents: 900, split: parts(['Fun', 300], ['Health', 600]) });
  b.clock.now = a.clock.now + 60000;
  await b.store.commit([{ id: tx.id, note: 'only the note changed' }]);
  await a.sync.now(); await b.sync.now(); await a.sync.now();
  for (const d of [a, b]) assert.equal(SS.budgetLines(d.store, d.store.get(tx.id)).reduce((s, l) => s + l.cents, 0), d.store.get(tx.id).amountCents);
});

test('a change that lands between download and upload isn’t lost', async t => {
  const gh = await mockGitHub(); t.after(gh.close);
  const a = await device(gh), b = await device(gh, { methods: false });
  await a.join(); await b.join();
  await a.spend('Fuel', 100, { payee: 'A' });
  await b.spend('Fuel', 100, { payee: 'B', paymentMethodId: a.m.cash });
  let reads = 0;
  gh.before = async (method, path) => {
    if (method !== 'GET' || !/gists\/g/.test(path) || ++reads !== 2) return;
    gh.before = null;
    await b.sync.now();        // just before A's second look
  };
  await a.sync.now();
  assert.equal(a.sync.state, 'ok');
  await b.sync.now();
  assert.deepEqual(ids(a), ['A', 'B']);
  assert.deepEqual(ids(b), ['A', 'B']);
});

test('files over 1 MB are fetched whole, without sending the token to the raw host', async t => {
  const gh = await mockGitHub({ truncateAt: 200 }); t.after(gh.close);
  const a = await device(gh), b = await device(gh, { methods: false });
  await a.spend('Fuel', 100, { payee: 'A' });
  await a.join(); await b.join();
  assert.deepEqual(ids(b), ['A']);
  assert.ok(gh.log.some(r => r.path.startsWith('/raw/')));
});

test('wrong passphrase, wrong token and a token that reaches too much are refused', async t => {
  const gh = await mockGitHub({ tokens: { good: 'gist', wide: 'gist, repo', fine: '' } }); t.after(gh.close);
  const a = await device(gh), b = await device(gh, { methods: false });
  await a.join();
  await assert.rejects(b.sync.look('bad'), e => e.code === 'auth');
  await assert.rejects(b.sync.look('wide'), e => e.code === 'scope' && /repo/.test(e.message));
  await b.sync.look('fine');
  await assert.rejects(b.join({ passphrase: 'nope' }), SS.WrongPassphrase);
  assert.equal(b.sync.on, false, 'sync stays off after a failed start');
});

test('changing the passphrase pauses other devices until they enter it', async t => {
  const gh = await mockGitHub(); t.after(gh.close);
  const a = await device(gh), b = await device(gh, { methods: false });
  await a.join(); await b.join();
  await a.sync.changePassphrase('a brand new passphrase');
  assert.equal(a.sync.state, 'ok');
  await b.spend('Fuel', 100, { payee: 'B', paymentMethodId: a.m.cash });
  await b.sync.now();
  assert.equal(b.sync.state, 'needs-passphrase');
  await assert.rejects(b.sync.enterNew('nope'), SS.WrongPassphrase);
  await b.sync.enterNew('a brand new passphrase');
  assert.equal(b.sync.state, 'ok');
  await a.sync.now();
  assert.deepEqual(ids(a), ['B']);
});

test('the browser never saves the token in plain text, and asks for the passphrase after a restart unless told to remember', async t => {
  const gh = await mockGitHub(); t.after(gh.close);
  const a = await device(gh);
  await a.join({ remember: false });
  assert.ok(!JSON.stringify([...a.store.db.kv]).includes('good'));
  const again = new SS.Sync({ store: a.store, secrets: new SS.BrowserSecrets(a.store.db), api: gh.url });
  await again.start();
  assert.equal(again.state, 'locked');
  await assert.rejects(again.unlock('nope'), SS.WrongPassphrase);
  await again.unlock(PASS, true);
  assert.equal(again.state, 'ok');
  const third = new SS.Sync({ store: a.store, secrets: new SS.BrowserSecrets(a.store.db), api: gh.url });
  await third.start();
  assert.equal(third.state, 'ok');
  assert.equal((await a.store.db.get('syncKey')).extractable, false);
});

test('a damaged or deleted gist never wipes anything', async t => {
  const gh = await mockGitHub(); t.after(gh.close);
  const a = await device(gh);
  await a.spend('Fuel', 100, { payee: 'A' });
  await a.join();
  const [id] = gh.gists.keys();
  gh.write(id, '{"app":"something else"}');
  await a.sync.now();
  assert.equal(a.sync.state, 'error');
  assert.equal(gh.gists.get(id).content, '{"app":"something else"}');
  gh.gists.clear();
  await a.sync.now();
  assert.equal(a.sync.state, 'ok');
  assert.equal(gh.gists.size, 1);
  assert.deepEqual(ids(a), ['A']);
  gh.fail = { status: 401 }; await a.sync.now(); assert.equal(a.sync.state, 'auth');
  gh.fail = { status: 403, headers: { 'retry-after': '60' } }; await a.sync.now(); assert.equal(a.sync.state, 'error');
  await gh.close(); await a.sync.now(); assert.equal(a.sync.state, 'offline');
});

test('a forgotten passphrase can be replaced from a device that still has the data', async t => {
  const gh = await mockGitHub(); t.after(gh.close);
  const a = await device(gh);
  await a.spend('Fuel', 100, { payee: 'A' });
  await a.join();
  await a.sync.stop();
  await a.join({ passphrase: 'a second passphrase', replace: true });
  assert.equal(gh.gists.size, 1);
  const b = await device(gh, { methods: false });
  await b.join({ passphrase: 'a second passphrase' });
  assert.deepEqual(ids(b), ['A']);
});

test('checking while the app is open picks up the other device’s changes, and is quiet when there are none', async t => {
  const gh = await mockGitHub(); t.after(gh.close);
  const a = await device(gh), b = await device(gh, { methods: false });
  await a.join(); await b.join(); await a.sync.now();
  const states = []; a.sync.onState = s => states.push(s.state);
  const sent = gh.log.length;
  await a.sync.check(); await a.sync.check();
  assert.equal(gh.unchanged, 2);
  assert.equal(gh.log.length, sent + 2, 'one small request each time');
  assert.deepEqual(states, ['ok', 'ok'], 'never shows Syncing');

  await b.spend('Fuel', 100, { payee: 'B', paymentMethodId: a.m.cash }); await b.sync.now();
  await a.sync.check();
  assert.deepEqual(ids(a), ['B']);

  /* It recovers from a dropped connection, and leaves a refused token alone. */
  gh.fail = { status: 500 }; await a.sync.check(); assert.equal(a.sync.state, 'error');
  gh.fail = null; await a.sync.check(); assert.equal(a.sync.state, 'ok');
  gh.fail = { status: 401 }; await a.sync.check(); assert.equal(a.sync.state, 'auth');
  const n = gh.log.length; await a.sync.check(); assert.equal(gh.log.length, n);
  gh.fail = null;
  await a.sync.stop(); await a.sync.check(); assert.equal(a.sync.state, 'off');
});
