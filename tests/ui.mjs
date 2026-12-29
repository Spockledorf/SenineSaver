// Runs the real page in Chromium: first as the Windows app, then as the Android app with the phone's
// plugins faked, with both syncing through the mock GitHub. Usage: node tests/ui.mjs [--shots]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { serve } from '../scripts/serve.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { mockGitHub } = require('./mock-github.js');

const SHOTS = process.argv.includes('--shots');
if (SHOTS) mkdirSync(new URL('./shots', import.meta.url), { recursive: true });
const server = await serve(0), base = `http://localhost:${server.address().port}/`;
const gh = await mockGitHub({ tokens: { tok: 'gist' } });
const browser = await chromium.launch();
const problems = [];
let step = '';
const at = s => { step = s; console.log('  ' + s); };

async function open({ native = false, dark = false, ...ctxOpt }) {
  const ctx = await browser.newContext({ locale: 'en-US', timezoneId: 'America/Denver', reducedMotion: 'reduce', colorScheme: dark ? 'dark' : 'light', ...ctxOpt });
  await ctx.route('https://api.github.com/**', async r => {
    const q = r.request(), h = { ...(await q.allHeaders()) }; delete h.host;
    const res = await fetch(gh.url + new URL(q.url()).pathname + new URL(q.url()).search, { method: q.method(), headers: h, body: q.postData() || undefined });
    await r.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
  });
  if (native) {
    await ctx.addInitScript(fakePhone);
    await ctx.route('**/_capacitor_file_/**', r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420"><rect width="300" height="420" fill="#fff"/><text x="20" y="40" font-family="monospace">GREEN VALLEY MARKET</text><text x="20" y="90" font-family="monospace">BANANAS  1.38</text></svg>' }));
  }
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`${step}: ${e.stack}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`${step}: ${m.text()}`); });
  page.setDefaultTimeout(8000);
  await page.clock.install({ time: new Date('2026-07-15T10:00:00-06:00') });
  await page.goto(base);
  return page;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: new URL(`./shots/${name}.png`, import.meta.url).pathname, fullPage: true }); };
const dlg = p => p.locator('dialog').last();
const field = (p, label) => dlg(p).getByLabel(label, { exact: true });
const press = (p, name) => dlg(p).getByRole('button', { name, exact: true }).click();
const gone = p => p.waitForFunction(() => !document.querySelector('dialog'));
async function add(p, { type, amount, payee, category, method }) {
  await p.getByRole('button', { name: /^Add( transaction)?$/ }).filter({ visible: true }).first().click();
  if (type) await dlg(p).getByText(type, { exact: true }).click();
  await field(p, 'Amount').fill(amount);
  if (payee) await field(p, type === 'Income' ? 'From' : 'Payee').fill(payee);
  if (category) await dlg(p).locator('[name=categoryId]').selectOption({ label: category });
  if (method) await dlg(p).getByText(method, { exact: true }).click();
  await press(p, 'Save');
}
const main = p => p.locator('#main');
const go = (p, name) => p.locator('#nav').getByRole('link', { name, exact: true }).click();
const assigned = (p, name) => p.getByLabel('Assigned to ' + name, { exact: true });
const has = async (p, text) => { await main(p).getByText(text, { exact: false }).first().waitFor(); };

function fakePhone() {
  const calls = (window.calls = []), listeners = (window.phone = {}), secrets = JSON.parse(sessionStorage.secrets || '{}'), files = {}, pending = new Map();
  const on = ns => (name, fn) => { listeners[ns + '.' + name] = fn; };
  const log = (n, f) => async o => { calls.push([n, o]); return f ? f(o || {}) : {}; };
  let granted = 'prompt';
  const keep = () => { sessionStorage.secrets = JSON.stringify(secrets); return {}; };      // a real phone keeps these when the app restarts
const px = '/_capacitor_file_/shot.jpg';
  window.receipt = { store: 'GREEN VALLEY MARKET', lines: [['BANANAS', '1.38'], ['BATH TOWEL', '20.00'], ['SUBTOTAL', '21.38'], ['TAX', '2.09'], ['TOTAL', '23.47']] };
  window.Capacitor = {
    isNativePlatform: () => true, convertFileSrc: () => px,
    Plugins: {
      LocalNotifications: {
        checkPermissions: log('LN.check', () => ({ display: granted })), requestPermissions: log('LN.request', () => { granted = 'granted'; return { display: granted }; }),
        createChannel: log('LN.channel'), getPending: async () => ({ notifications: [...pending.values()].map(n => ({ id: n.id })) }), getDeliveredNotifications: async () => ({ notifications: [] }), removeDeliveredNotifications: log('LN.removeDelivered'),
        schedule: log('LN.schedule', o => { o.notifications.forEach(n => pending.set(n.id, n)); return {}; }), cancel: log('LN.cancel', o => { o.notifications.forEach(n => pending.delete(n.id)); return {}; }), addListener: on('LN'),
      },
      Shortcut: { take: async () => { const a = window.pendingShortcut; window.pendingShortcut = null; return a ? { action: a } : {}; }, addListener: on('Shortcut') },
      App: { addListener: on('App'), minimizeApp: log('App.minimize') },
      Secrets: { set: log('Secrets.set', o => { secrets[o.key] = o.value; return keep(); }), get: async o => (secrets[o.key] ? { value: secrets[o.key] } : {}), remove: log('Secrets.remove', o => { delete secrets[o.key]; return keep(); }) },
      Camera: { takePhoto: log('Camera.take', () => ({ uri: '/cache/shot.jpg', webPath: px, saved: false })), chooseFromGallery: log('Camera.choose', () => ({ results: [{ uri: '/cache/pick.jpg', webPath: px }] })) },
      TextRecognition: { processImage: log('OCR', () => {
        const r = window.receipt, box = (text, left, top) => ({ text, boundingBox: { left, top, right: left + 90, bottom: top + 20 } });
        return { text: '', blocks: [{ lines: [box(r.store, 10, 0), box('07/14/2026', 10, 30)] }, { lines: r.lines.map((l, i) => box(l[0], 10, 60 + i * 30)) }, { lines: r.lines.map((l, i) => box(l[1], 200, 62 + i * 30)) }] };
      }) },
      Filesystem: { writeFile: log('FS.write', o => { files[o.path] = 1; return { uri: 'file:///x/' + o.path }; }), deleteFile: log('FS.delete'), getUri: async o => ({ uri: 'file:///x/' + o.path }) },
      Share: { share: log('Share') },
      Look: { palette: async () => ({ accent1_100: '#ADF0D0', accent1_200: '#4CDF99', accent1_300: '#22C376', accent1_500: '#188852', accent1_600: '#136C41', accent1_700: '#0E5131', accent3_200: '#C5C2EB', accent3_600: '#544DC4', neutral1_10: '#FBFCFC', neutral1_50: '#EDF1EF', neutral1_100: '#DBE4E0', neutral1_800: '#26332D', neutral1_900: '#161D1A', neutral2_200: '#C6C6C6', neutral2_300: '#ABABAB', neutral2_400: '#909090', neutral2_500: '#767676', neutral2_700: '#464646' }) },
      SystemBars: { setStyle: log('Bars.style') },
      Lock: { get: async () => ({ available: true, on: false, minutes: 1 }), set: log('Lock.set', o => ({ available: true, on: o.on, minutes: o.minutes })) },
    },
  };
  window.pendingNotes = () => [...pending.values()];
}

try {
  console.log('Windows app');
  const w = await open({ viewport: { width: 1280, height: 900 } });
  at('first run');
  assert.equal(await w.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none', 'no ring around the heading');
  await shot(w, '01-welcome');
  await w.getByRole('button', { name: 'Set up a new budget' }).click();
  await w.getByLabel('Add your own to Personal (separate with commas)').fill('Gifts, Books');
  await w.getByLabel('Car repairs').uncheck();
  await shot(w, '02-setup');
  await w.getByRole('button', { name: 'Next' }).click();
  await w.getByLabel('Amount').fill('1,000.00');
  await w.getByRole('button', { name: 'Next' }).click();
  await w.getByRole('button', { name: 'Cash' }).click();
  await w.getByRole('button', { name: 'Credit card' }).click();
  assert.equal(await field(w, 'Days until a purchase is ready to pay').inputValue(), '2');
  await field(w, 'Name').fill('Visa'); await press(w, 'Add'); await gone(w);
  await w.getByRole('button', { name: 'Debit card' }).click(); await field(w, 'Name').fill('Checking debit'); await press(w, 'Add'); await gone(w);
  await w.getByRole('button', { name: 'Start budgeting' }).click();
  await has(w, '$1,000.00');

  at('assign every dollar');
  await assigned(w, 'Groceries').fill('400'); await w.keyboard.press('Enter');
  assert.equal(await w.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Assigned to Eating out');
  await w.keyboard.type('100'); await w.keyboard.press('Tab');
  await assigned(w, 'Books').fill('500'); await assigned(w, 'Books').blur();
  await has(w, 'Every dollar has a job.');
  await assigned(w, 'Books').fill('abc'); await assigned(w, 'Books').blur();
  await w.locator('#toast').getByText('Enter an amount like 12.34.').waitFor();
  assert.equal(await assigned(w, 'Books').inputValue(), '500.00');

  at('paycheck and tithing');
  await go(w, 'Dashboard');
  await add(w, { type: 'Income', amount: '1234.56', payee: 'Work' });
  await dlg(w).getByText('$1,111.10 goes to To assign.').waitFor();
  await shot(w, '03-tithing');
  await press(w, 'Done'); await gone(w);
  await has(w, '$123.46'); await has(w, '$1,111.10');
  await w.getByRole('button', { name: 'Record tithing and fast offering' }).click();
  assert.equal(await field(w, 'Amount').inputValue(), '128.46');
  await field(w, 'Payee').fill('Church'); await dlg(w).getByText('Checking debit').click(); await press(w, 'Save'); await gone(w);
  assert.equal(await main(w).getByRole('button', { name: /^Record tithing/ }).count(), 0);

  at('card purchase, duplicate warning, category suggestion');
  await add(w, { amount: '50', payee: 'Corner Market', category: 'Groceries', method: 'Visa' }); await gone(w);
  await w.getByRole('button', { name: 'Add transaction' }).click();
  await field(w, 'Amount').fill('50'); await field(w, 'Payee').fill('corner market');
  assert.equal(await dlg(w).locator('[name=categoryId] option:checked').innerText(), 'Groceries');
  assert.equal(await dlg(w).locator('[name=paymentMethodId]:checked + span').innerText(), 'Visa');
  await press(w, 'Save');
  await dlg(w).getByText('Save this again?').waitFor(); await shot(w, '04-duplicate'); await press(w, 'Go back');
  await press(w, 'Cancel'); await gone(w);
  assert.equal(await main(w).getByRole('button', { name: 'Record payoff' }).count(), 0, 'nothing is ready on day one');

  at('typed split');
  await w.getByRole('button', { name: 'Add transaction' }).click();
  await field(w, 'Amount').fill('23.47'); await field(w, 'Payee').fill('Big Store');
  await dlg(w).locator('[name=categoryId]').selectOption({ label: 'Groceries' });
  await dlg(w).getByRole('button', { name: 'Split between categories' }).click();
  await field(w, 'Item 1').fill('Apples'); await field(w, 'Price of item 1').fill('10.99');
  await field(w, 'Item 2').fill('Shirt'); await field(w, 'Price of item 2').fill('6.00'); await field(w, 'Category of item 2').selectOption({ label: 'Clothing' });
  await field(w, 'Tax').fill('1.49');
  await dlg(w).getByText('$4.99 of the total isn’t in the items yet').waitFor();
  await press(w, 'Save'); await dlg(w).getByText('The items are $4.99 short of the total.').waitFor();
  await field(w, 'Category for the difference').selectOption({ label: 'Fun' });
  await press(w, 'Add the difference');
  await dlg(w).getByText('$11.73').waitFor();
  await shot(w, '05-split');
  await press(w, 'Save'); await gone(w);

  at('overspending and covering it');
  await go(w, 'Budget');
  await main(w).getByRole('button', { name: 'Cover' }).first().waitFor();
  await shot(w, '06-budget');
  await main(w).getByRole('row', { name: /^Fun/ }).getByRole('button', { name: 'Cover' }).click();
  assert.equal(await field(w, 'Amount').inputValue(), '5.33');
  await dlg(w).locator('[name=from]').selectOption({ label: 'Books' }); await press(w, 'Move'); await gone(w);
  assert.equal(await assigned(w, 'Books').inputValue(), '494.67');
  await assigned(w, 'Clothing').fill('2000'); await assigned(w, 'Clothing').blur();
  await has(w, 'You’ve assigned more than you have.');
  await assigned(w, 'Clothing').fill('1111.10'); await assigned(w, 'Clothing').blur();
  await has(w, 'Every dollar has a job.');

  at('two days later the card is ready to pay');
  await w.clock.setSystemTime(new Date('2026-07-17T08:00:00-06:00')); await w.clock.runFor(31000);
  await go(w, 'Dashboard');
  await has(w, 'Visa: $73.47 is ready to pay');
  await shot(w, '07-dashboard');
  await main(w).getByRole('button', { name: 'Record payoff' }).click();
  assert.equal(await field(w, 'Amount').inputValue(), '73.47');
  await dlg(w).getByRole('button', { name: 'Choose purchases' }).click();
  await dlg(w).getByLabel(/Corner Market/).check();
  assert.equal(await field(w, 'Amount').inputValue(), '50.00');
  await shot(w, '08-payoff');
  await press(w, 'Save'); await gone(w);
  await has(w, 'Visa: $23.47 is ready to pay');
  await go(w, 'Transactions');
  await w.locator('[data-filter=status]').selectOption({ label: 'Paid' });
  assert.equal(await main(w).locator('.tx').count(), 1);
  await w.locator('[data-filter=status]').selectOption({ label: 'All' });
  await w.locator('[data-filter=q]').fill('shirt');
  assert.equal(await main(w).locator('.tx').count(), 1, 'search finds split items');
  await w.locator('[data-filter=q]').fill('');
  await shot(w, '09-transactions');

  at('editing a split');
  await main(w).locator('.tx', { hasText: 'Big Store' }).click();
  assert.equal(await field(w, 'Price of item 3').inputValue(), '4.99');
  await dlg(w).getByRole('button', { name: 'Don’t split' }).click(); await press(w, 'Save'); await gone(w);

  at('goals, categories and payment methods');
  await go(w, 'Goals'); await w.getByRole('button', { name: 'New goal' }).click();
  await field(w, 'Name').fill('Trip <b>'); await field(w, 'Target').fill('600'); await field(w, 'Target date (optional)').fill('2026-10-31'); await press(w, 'Create goal'); await gone(w);
  await w.getByRole('button', { name: 'Add money' }).click();
  await dlg(w).locator('[name=from]').selectOption({ label: 'Books' }); await field(w, 'Amount').fill('200'); await press(w, 'Move'); await gone(w);
  await has(w, '$400.00 to go: $100.00 a month until October 2026');
  await shot(w, '10-goals');
  await go(w, 'Categories');
  await w.getByRole('button', { name: 'Edit Groceries' }).click(); await press(w, 'Archive'); await dlg(w).getByText('Archive Groceries?').waitFor(); await press(w, 'Cancel');
  await field(w, 'Name').fill('Food at home'); await press(w, 'Save'); await gone(w); await has(w, 'Food at home');
  await w.getByRole('button', { name: 'Move Eating out up' }).click();
  await w.waitForFunction(() => document.querySelector('#main').innerText.indexOf('Eating out') < document.querySelector('#main').innerText.indexOf('Food at home'));
  await shot(w, '11-categories');
  await go(w, 'Payment methods'); await has(w, 'Owed in all'); await shot(w, '12-methods');

  at('sync on');
  await go(w, 'Settings'); await w.getByRole('button', { name: 'Turn on sync' }).click();
  await field(w, 'GitHub token').fill('nope'); await press(w, 'Continue'); await dlg(w).getByText('GitHub didn’t accept the token').waitFor();
  await field(w, 'GitHub token').fill('tok'); await press(w, 'Continue');
  await field(w, 'New passphrase').fill('short'); await press(w, 'Turn on sync'); await dlg(w).getByText('Use at least 10 characters').waitFor();
  await field(w, 'New passphrase').fill('four words make sense'); await field(w, 'Type it again').fill('four words make sense');
  await shot(w, '13-passphrase');
  await press(w, 'Turn on sync'); await gone(w);
  await has(w, 'Up to date.');
  await w.clock.runFor(5000);
  await shot(w, '14-settings');

  at('reload: data is kept and sync asks for the passphrase');
  await w.reload(); await has(w, 'Enter your passphrase to sync');
  await w.getByRole('button', { name: 'Unlock sync' }).first().click();
  await field(w, 'Passphrase').fill('wrong one here'); await press(w, 'Unlock'); await dlg(w).getByText('That passphrase isn’t right').waitFor();
  await field(w, 'Passphrase').fill('four words make sense'); await dlg(w).getByLabel(/Remember/).check(); await press(w, 'Unlock'); await gone(w);
  await w.reload(); await go(w, 'Settings'); await has(w, 'Up to date.');

  console.log('Android app');
  const phone = { native: true, viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
  const p = await open(phone);
  await p.clock.setSystemTime(new Date('2026-07-17T08:00:00-06:00'));
  at('connects and gets everything');
  await p.getByRole('button', { name: 'Connect to my other device' }).click();
  await field(p, 'GitHub token').fill('tok'); await press(p, 'Continue');
  await field(p, 'Passphrase').fill('not the right one'); await press(p, 'Connect'); await dlg(p).getByText('That passphrase didn’t open the synced data').waitFor();
  await field(p, 'Passphrase').fill('four words make sense'); await press(p, 'Connect'); await gone(p);
  await has(p, 'Visa: $23.47 is ready to pay');
  await shot(p, '20-phone-dashboard');
  assert.equal(await p.locator('#nav a').filter({ visible: true }).count(), 5);
  await go(p, 'Budget'); await has(p, 'Food at home');
  assert.equal(await main(p).locator('input').count(), 0, 'the budget is read-only on the phone');
  await shot(p, '21-phone-budget');

  at('notifications');
  await go(p, 'Settings'); await p.getByRole('button', { name: 'Allow notifications' }).click();
  await p.clock.runFor(1000);
  await p.waitForFunction(() => window.pendingNotes().length > 0);
  let notes = await p.evaluate(() => window.pendingNotes().map(n => [n.title, new Date(n.schedule.at).toISOString()]));
  assert.deepEqual(notes[0], ['Pay Visa: $23.47', '2026-07-17T15:00:00.000Z']);
  assert.equal(new Set(notes.map(n => n[1])).size, notes.length);

  at('receipt by icon shortcut, reviewed and split');
  await p.evaluate(() => { window.pendingShortcut = 'snap'; window.phone['Shortcut.shortcut'](); });
  await dlg(p).getByText('Review receipt').waitFor();
  assert.equal(await field(p, 'Payee').inputValue(), 'GREEN VALLEY MARKET');
  assert.equal(await field(p, 'Total').inputValue(), '23.47');
  assert.equal(await field(p, 'Date').inputValue(), '2026-07-14');
  await shot(p, '22-phone-review');
  assert.equal(await p.evaluate(() => window.SS.app.store.all('Receipt').filter(r => r.store === 'GREEN VALLEY MARKET').length), 0, 'nothing is saved before Save');
  await dlg(p).locator('[name=categoryId]').selectOption({ label: 'Food at home' });
  await dlg(p).getByRole('button', { name: 'Split between categories' }).click();
  await field(p, 'Category of item 2').selectOption({ label: 'Clothing' });
  await dlg(p).getByText('$21.96').waitFor();
  await shot(p, '23-phone-split');
  await dlg(p).getByText('Visa', { exact: true }).click(); await press(p, 'Save'); await gone(p);
  const calls = await p.evaluate(() => window.calls.map(c => c[0]));
  assert.ok(calls.includes('FS.write') && calls.includes('FS.delete'));
  await go(p, 'Transactions'); await main(p).locator('.tx', { hasText: 'GREEN VALLEY' }).click();
  await press(p, 'View receipt photo'); await p.getByAltText('Receipt photo').waitFor(); await press(p, 'Close');
  await dlg(p).getByText('Text read from the receipt').waitFor();

  at('back button closes the dialog, then goes home, then leaves');
  await p.evaluate(() => window.phone['App.backButton']()); await gone(p);
  await p.evaluate(() => window.phone['App.backButton']()); await p.waitForFunction(() => location.hash === '#dashboard');
  await p.evaluate(() => window.phone['App.backButton']());
  assert.ok((await p.evaluate(() => window.calls.map(c => c[0]))).includes('App.minimize'));

  at('tapping a reminder opens a filled-in payoff; paying clears the reminders');
  const cardId = await p.evaluate(() => window.pendingNotes()[0].extra.cardId);
  await p.evaluate(id => window.phone['LN.localNotificationActionPerformed']({ notification: { extra: { kind: 'payoff', cardId: id } } }), cardId);
  assert.equal(await field(p, 'Amount').inputValue(), await p.evaluate(id => window.SS.money.plain(window.SS.app.L.card(id).readyCents), cardId));
  await shot(p, '24-phone-payoff');
  await press(p, 'Save'); await gone(p);
  await p.clock.runFor(1000);
  await p.waitForFunction(() => window.pendingNotes().length === 0);

  at('typed entry on the phone');
  await add(p, { amount: '8.25', payee: 'Taqueria', category: 'Eating out', method: 'Cash' }); await gone(p);
  await shot(p, '25-phone-dashboard');

  at('colors: the phone’s own, and each device keeps its own choice');
  const bg = x => x.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(await bg(p), 'rgb(237, 241, 239)'); assert.equal(await bg(w), 'rgb(235, 240, 245)');
  await go(p, 'Settings');
  assert.equal(await p.getByLabel('Color theme').inputValue(), 'phone');
  assert.equal(await w.getByLabel('Color theme').locator('option').count(), 4, 'a browser has no phone colors to offer');
  await p.getByLabel('Light or dark').selectOption('dark'); assert.equal(await bg(p), 'rgb(22, 29, 26)');
  assert.deepEqual(await p.evaluate(() => window.calls.filter(c => c[0] === 'Bars.style').at(-1)[1]), { style: 'DARK' });
  await p.getByLabel('Accent color').fill('#112233'); await has(p, 'Hard to read in dark mode');
  await shot(p, '26-phone-colors');
  await p.getByRole('button', { name: 'Use the theme’s own' }).click();
  assert.equal(await p.getByLabel('Accent color').inputValue(), '#4cdf99');
  await p.getByLabel('Color theme').selectOption('warm'); assert.equal(await bg(p), 'rgb(26, 24, 21)');
  await p.reload(); await p.waitForFunction(() => !document.querySelector('#app').hidden); assert.equal(await bg(p), 'rgb(26, 24, 21)');
  assert.equal(await bg(w), 'rgb(235, 240, 245)');

  at('both devices end up the same');
  await go(p, 'Settings'); await p.getByRole('button', { name: 'Sync now' }).click(); await has(p, 'Up to date.');
  await w.getByRole('button', { name: 'Sync now' }).click(); await has(w, 'Up to date.');
  const snap = x => x.evaluate(() => JSON.stringify(window.SS.app.store.snapshot()));
  await w.waitForFunction(() => window.SS.app.store.all('Transaction').some(t => t.payee === 'Taqueria'));
  assert.equal(await snap(w), await snap(p));
  const synced = [...gh.gists.values()][0].content;
  for (const s of ['Taqueria', 'photo', 'four words', 'tok"']) assert.ok(!synced.includes(s));

  at('backup and restore');
  const [dl] = await Promise.all([w.waitForEvent('download'), w.getByRole('button', { name: 'Save a backup' }).click()]);
  const file = await dl.path(), fresh = await open({ viewport: { width: 1280, height: 900 }, dark: true });
  const [ch] = await Promise.all([fresh.waitForEvent('filechooser'), fresh.getByRole('button', { name: 'Restore from a backup' }).click()]);
  await ch.setFiles(file);
  await has(fresh, 'Spent and budgeted');
  assert.equal(await snap(fresh), await snap(w));
  await shot(fresh, '30-dark-dashboard');
  await go(fresh, 'Budget'); await shot(fresh, '31-dark-budget');

  at('the web page on an iPhone-sized screen');
  const i = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await i.getByRole('button', { name: 'Connect to my other device' }).click();
  await field(i, 'GitHub token').fill('tok'); await press(i, 'Continue');
  await field(i, 'Passphrase').fill('four words make sense'); await dlg(i).getByLabel('Remember on this device, so it syncs without asking').check(); await press(i, 'Connect'); await gone(i);
  await go(i, 'Settings'); await has(i, 'this browser on this device'); await shot(i, '40-iphone-settings');
  assert.ok(!/computer/i.test(await main(i).innerText()));
  await go(i, 'Budget'); await shot(i, '41-iphone-budget');

  at('changes show up on the other device while it’s open, without disturbing typing');
  await assigned(i, 'Books').click(); await i.keyboard.type('12');
  await go(w, 'Dashboard'); await add(w, { amount: '7.77', payee: 'Car wash', category: 'Fuel', method: 'Cash' }); await gone(w);
  await w.clock.runFor(5000); await w.waitForFunction(() => window.SS.app.sync.state === 'ok');
  assert.ok(await i.evaluate(() => !window.SS.app.store.all('Transaction').some(t => t.payee === 'Car wash')));
  await i.clock.runFor(31000);
  await i.waitForFunction(() => window.SS.app.store.all('Transaction').some(t => t.payee === 'Car wash'));
  await has(i, '$7.77');
  assert.equal(await assigned(i, 'Books').inputValue(), '12');
  assert.equal(await i.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Assigned to Books');

  at('Home Screen icon');
  const man = await (await fetch(base + 'manifest.webmanifest')).json();
  for (const src of [...man.icons.map(x => x.src), await i.locator('link[rel=apple-touch-icon]').getAttribute('href')]) assert.equal((await fetch(base + src)).headers.get('content-type'), 'image/png');

  at('nothing scrolls sideways on a narrow phone');
  await i.setViewportSize({ width: 360, height: 740 });
  for (const v of ['Dashboard', 'Budget', 'Transactions', 'Payment', 'Settings']) { await go(i, v); const o = await i.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(o <= 0, `web ${v} is ${o}px too wide`); }
  await p.setViewportSize({ width: 360, height: 740 });
  for (const v of ['Dashboard', 'Budget', 'Transactions', 'Payment', 'Settings']) { await go(p, v); const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(o <= 0, `${v} is ${o}px too wide`); }
  assert.deepEqual(problems.filter(x => !/401|Failed to load resource/.test(x)), []);
  console.log('All good.');
} catch (e) {
  console.error(`Failed at: ${step}\n`, e.message, '\n', e.stack.split('\n').find(l => l.includes('ui.mjs')) || '', '\n', problems.join('\n'));
  for (const c of browser.contexts()) for (const [i, pg] of c.pages().entries()) await pg.screenshot({ path: `/tmp/fail-${browser.contexts().indexOf(c)}-${i}.png` }).catch(() => {});
  process.exitCode = 1;
} finally { await browser.close(); server.close(); await gh.close(); }
