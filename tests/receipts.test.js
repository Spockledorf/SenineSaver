'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { SS } = require('./helpers.js');
const dir = path.join(__dirname, 'fixtures', 'receipts');

for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.txt'))) {
  test('reads the ' + f.replace('.txt', '') + ' receipt', () => {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const want = JSON.parse(fs.readFileSync(path.join(dir, f.replace('.txt', '.json')), 'utf8'));
    const { rawText, items, unsure, ...got } = SS.receipts.parse(text, { today: '2026-07-15' });
    assert.deepEqual({ ...got, items: items.map(i => [i.description, i.amountCents]), unsure: unsure.sort() }, { ...want, unsure: want.unsure.sort() });
    assert.equal(rawText, text);
  });
}

test('names and prices read as two separate columns are joined back into rows', () => {
  const line = (text, left, top) => ({ text, boundingBox: { left, top, right: left + 100, bottom: top + 20 } });
  const blocks = [
    { lines: [line('CORNER SHOP', 40, 0), line('07/01/2026', 40, 30)] },
    { lines: [line('BREAD', 10, 60), line('JAM', 10, 90), line('SUBTOTAL', 10, 120), line('TAX', 10, 150), line('TOTAL', 10, 180)] },
    { lines: [line('2.50', 300, 63), line('4.00', 300, 88), line('6.50', 300, 124), line('0.20', 300, 151), line('6.70', 300, 177)] },
  ];
  const text = SS.receipts.rowsFromBlocks(blocks);
  assert.equal(text.split('\n')[2], 'BREAD  2.50');
  const r = SS.receipts.parse(text, { today: '2026-07-15' });
  assert.deepEqual([r.subtotalCents, r.taxCents, r.totalCents, r.items.length, r.unsure], [650, 20, 670, 2, []]);
});

test('unreadable text gives an empty form, not an error', () => {
  for (const t of ['', '???', 'TOTAL', '\n\n']) {
    const r = SS.receipts.parse(t);
    assert.equal(r.totalCents, null);
    assert.deepEqual(r.items, []);
    for (const f of ['date', 'total', 'items']) assert.ok(r.unsure.includes(f));
  }
});
