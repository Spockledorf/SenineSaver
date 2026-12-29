// Imports made-up statements, printed to real PDFs, on the web page and in the Android app's shell.
// Usage: node tests/import-ui.mjs [--shots]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { serve } from '../scripts/serve.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const fake = require('./fixtures/statements.js');
const SHOTS = process.argv.includes('--shots');
if (SHOTS) mkdirSync(new URL('./shots', import.meta.url), { recursive: true });
const server = await serve(0), base = `http://localhost:${server.address().port}/`, browser = await chromium.launch(), problems = [];
let step = '';
const at = s => { step = s; console.log('  ' + s); };
const shot = async (p, name, fullPage = true) => { if (SHOTS) await p.screenshot({ path: new URL(`./shots/${name}.png`, import.meta.url).pathname, fullPage }); };

async function pdf(name, lines) {
  const p = await browser.newPage(), esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  await p.setContent(`<style>body{font:9px Arial}div{display:flex;gap:26px;height:14px}</style>${lines.map(l => `<div>${l.split('\t').map(c => `<span>${esc(c)}</span>`).join('')}</div>`).join('')}`);
  const buffer = await p.pdf({ format: 'Letter' });
  await p.close();
  return { name, mimeType: 'application/pdf', buffer };
}
async function open(options, native) {
  const ctx = await browser.newContext({ locale: 'en-US', timezoneId: 'America/Denver', reducedMotion: 'reduce', ...options });
  await ctx.route(u => !u.href.startsWith(base), r => { problems.push('asked for ' + r.request().url()); return r.abort(); });
  if (native) await ctx.addInitScript(() => {
    const no = new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, convertFileSrc: x => x, Plugins: new Proxy({}, { get: (_, k) => (k === 'Look' ? undefined : k === 'LocalNotifications' ? { ...Object.fromEntries(['createChannel', 'schedule', 'cancel', 'addListener', 'removeDeliveredNotifications'].map(n => [n, async () => ({})])), checkPermissions: async () => ({ display: 'granted' }), requestPermissions: async () => ({ display: 'granted' }), getPending: async () => ({ notifications: [] }), getDeliveredNotifications: async () => ({ notifications: [] }) } : no) }) };
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => problems.push(`${step}: ${e.stack}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`${step}: ${m.text()}`); });
  await page.clock.install({ time: new Date('2026-07-01T10:00:00-06:00') });
  await page.goto(base);
  await page.locator('#gate-body h1').waitFor();
  await page.evaluate(async () => {
    const { L } = SS.app;
    await L.addStarter(SS.model.STARTER);
    await L.saveMethod({ name: 'Checking', kind: 'debit' });
    await L.saveTransaction({ type: 'income', date: '2026-07-01', payee: 'Starting money', amountCents: 500000, isPaycheck: false });
    await L.saveSettings({ setupDone: true });
  });
  await page.reload();
  await page.locator('#nav').waitFor();
  return page;
}
const main = p => p.locator('#main'), has = (p, t) => main(p).getByText(t).first().waitFor();
const txs = p => p.evaluate(() => SS.app.store.all('Transaction').map(t => [t.payee, t.type, t.amountCents]));

try {
  const [card, checking, savings, junk] = await Promise.all([pdf('card.pdf', fake.card), pdf('checking.pdf', fake.checking), pdf('savings.pdf', fake.savings), pdf('letter.pdf', ['Dear customer, thank you for banking with us.'])]);
  console.log('Web page');
  const w = await open({ viewport: { width: 1280, height: 900 } });
  at('several PDFs at once, and one that isn’t a statement');
  await w.locator('#nav').getByRole('link', { name: 'Import statements' }).click();
  await shot(w, '50-import');
  await w.locator('[data-imp-file]').setInputFiles([checking, card, savings, junk, { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello') }]);
  await has(w, 'Credit card ending in 1111');
  await has(w, 'No transactions were found in this PDF'); await has(w, 'isn’t a PDF');
  assert.equal(await main(w).getByText('adds up to the closing balance').count(), 3);

  at('says which card and accounts they are');
  const ask = n => main(w).locator('section', { has: w.getByRole('heading', { name: n }) }).locator('[data-imp-account]');
  await ask('Account ending in 2222').selectOption({ label: 'Checking' });
  await ask('Account ending in 3333').selectOption('none');
  await ask('Credit card ending in 1111').selectOption('new');
  const dlg = w.locator('dialog').last();
  await dlg.getByLabel('Name').fill('Example Visa'); await dlg.getByRole('button', { name: 'Add', exact: true }).click();
  await w.waitForFunction(() => !document.querySelector('dialog'));
  assert.equal(await ask('Credit card ending in 1111').locator('option:checked').innerText(), 'Example Visa');
  await has(w, 'from before your budget started');
  await shot(w, '51-import-review');

  at('won’t add until each has a category, and offers to do the same payee at once');
  await w.getByRole('button', { name: 'Add to budget' }).click();
  await w.locator('#toast').getByText('still need a category').waitFor();
  assert.equal((await txs(w)).length, 1);
  await main(w).locator('.imp', { hasText: 'Example Arcade' }).first().locator('select').selectOption({ label: 'Fun' });
  await w.locator('#toast').getByRole('button', { name: 'Same for all' }).click();
  while (await main(w).locator('.imp.need').count()) await main(w).locator('.imp.need select').first().selectOption({ label: 'Clothing' });
  await w.getByRole('button', { name: 'Add to budget' }).click();
  await has(w, 'Added 16 transactions.');
  assert.equal(await w.evaluate(() => { const L = SS.app.L; return L.card(L.methods().find(m => m.kind === 'credit').id).owedCents; }), 9540);
  assert.equal((await txs(w)).filter(t => t[1] === 'cardPayoff').length, 2);

  at('undo, then add again, then it’s all known');
  await w.getByRole('button', { name: 'Undo' }).click(); await has(w, 'Choose PDFs');
  assert.deepEqual(await txs(w), [['Starting money', 'income', 500000]]);
  await w.locator('[data-imp-file]').setInputFiles([card]); await has(w, 'Credit card ending in 1111');
  await main(w).getByText('then deleted it').first().waitFor();
  await w.reload(); await w.goto(base + '#transactions'); await main(w).getByRole('link', { name: 'Import statements' }).click(); await has(w, 'Choose PDFs');

  console.log('Android app');
  const p = await open({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, colorScheme: 'dark' }, true);
  at('reached from Transactions, and everything fits');
  await p.locator('#nav').getByRole('link', { name: 'Transactions' }).click();
  await main(p).getByRole('link', { name: 'Import statements' }).click();
  await p.locator('[data-imp-file]').setInputFiles([checking, savings]);
  await has(p, 'Account ending in 2222');
  await p.locator('[data-imp-account="0"]').selectOption({ label: 'Checking' }); await p.locator('[data-imp-account="1"]').selectOption('none');
  await shot(p, '52-import-phone', false);
  await p.setViewportSize({ width: 360, height: 740 });
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(wide <= 0, `${wide}px too wide`);
  while (await main(p).locator('.imp.need').count()) await main(p).locator('.imp.need select').first().selectOption('skip');
  await p.getByRole('button', { name: 'Add to budget' }).click();
  await has(p, /Added \d+ transactions/);
  assert.ok((await txs(p)).some(t => t[0] === 'Example MFG Payroll'));
  assert.deepEqual(problems, []);
  console.log('All good.');
} catch (e) {
  console.error(`Failed at: ${step}\n`, e.message, '\n', e.stack.split('\n').find(l => l.includes('import-ui.mjs')) || '', '\n', problems.join('\n'));
  for (const [i, c] of browser.contexts().entries()) for (const pg of c.pages()) await pg.screenshot({ path: `/tmp/fail-import-${i}.png` }).catch(() => {});
  process.exitCode = 1;
} finally { await browser.close(); server.close(); }
