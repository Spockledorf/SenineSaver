/* Turns the text read from a receipt photo into a store, date, total, tax and items.
   It will get things wrong; the review screen is where they're fixed. `unsure` lists the fields to
   point out there. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { dates, money } = SS;

  /* A price at the end of a line, with an optional minus sign and tax letters: "3.49", "$12.00 T", "1.50- F".
     The reader sometimes puts a space after the point or reads the point as a comma. */
  const PRICE = /(?:^|[\s$:])(-\s?)?(\$\s?)?(-)?(\d{1,3}(?:,\d{3})+|\d{1,6})\s?[.,]\s?(\d{2})\s?(-)?\s*(?:[A-Z*]{1,2}\d?)?\s*$/i;
  function priceAtEnd(line) {
    const m = PRICE.exec(line);
    if (!m) return null;
    const cents = parseInt(m[4].replace(/,/g, ''), 10) * 100 + parseInt(m[5], 10);
    const text = line.slice(0, m.index).replace(/[\s.:$-]+$/, '').trim();
    return { cents: m[1] || m[3] || m[6] ? -cents : cents, text };
  }
  const letters = s => (s.match(/[A-Za-z]/g) || []).length;

  const RE = {
    subtotal: /\bSUB\s*-?\s*TOTAL\b|\bSUBTTL\b/i,
    total: /\bTOTAL\b|\bBALANCE\s+DUE\b|\bAMOUNT\s+DUE\b/i,
    notTotal: /\bSUB\s*-?\s*TOTAL\b|TOTAL\s+(?:NUMBER|ITEMS?|QTY|UNITS|SAVINGS?|SAVED|DISCOUNTS?|TAX|TENDER(?:ED)?|POINTS?|PAID)|\bITEMS?\s+TOTAL|SAVINGS?\s+TOTAL|TAX\s+TOTAL|TOTAL\s+YOU\s+SAVED/i,
    tax: /\b(?:SALES\s+|STATE\s+|LOCAL\s+|CITY\s+|COUNTY\s+|FOOD\s+)?TAX(?:ES)?\s?\d?\b|\bG\.?S\.?T\b|\bH\.?S\.?T\b/i,
    notTax: /TAXABLE|TAX\s*(?:ID|INVOICE|EXEMPT|#)|BEFORE\s+TAX|PRE-?TAX/i,
    pay: /\b(?:VISA|MASTER\s?CARD|AMEX|DISCOVER|DEBIT|CREDIT|CASH|CHANGE|TENDER(?:ED)?|CARD|PAYMENT|APPROVAL|AUTH|ACCOUNT|EBT|PAID)\b/i,
    quantity: /^\s*\d+(?:\.\d+)?\s*(?:LBS?|KG|OZ|EA|X)?\s*(?:@|X\b|AT\b)/i,
  };

  /* ---------------- text recognition gives blocks, not rows ---------------- */
  /* The names and the prices of a receipt often come back as two separate columns. This puts the
     pieces that sit at the same height back on one line, left to right. */
  function rowsFromBlocks(blocks) {
    const parts = [];
    for (const b of blocks || []) for (const l of b.lines || []) {
      const r = l.boundingBox;
      if (r && l.text.trim()) parts.push({ text: l.text.trim(), left: r.left, mid: (r.top + r.bottom) / 2, h: Math.max(1, r.bottom - r.top) });
    }
    parts.sort((a, b) => a.mid - b.mid);
    const rows = [];
    for (const p of parts) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(p.mid - row.mid) < Math.min(p.h, row.h) * 0.6) {
        row.parts.push(p);
        row.mid = row.parts.reduce((s, x) => s + x.mid, 0) / row.parts.length;
      } else rows.push({ parts: [p], mid: p.mid, h: p.h });
    }
    return rows.map(r => r.parts.sort((a, b) => a.left - b.left).map(p => p.text).join('  ')).join('\n');
  }

  /* ---------------- fields ---------------- */
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function makeDay(y, m, d) {
    y = +y; if (y < 100) y += 2000;
    const s = `${y}-${String(+m).padStart(2, '0')}-${String(+d).padStart(2, '0')}`;
    return dates.isDay(s) && y >= 2000 ? s : null;
  }
  function findDate(lines) {
    for (const l of lines) {
      let m;
      if ((m = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(l))) { const d = makeDay(m[1], m[2], m[3]); if (d) return d; }
      if ((m = /\b(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})\b/.exec(l))) { const d = makeDay(m[3], m[1], m[2]); if (d) return d; }
      if ((m = /\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i.exec(l)) && MONTHS.includes(m[1].toLowerCase())) { const d = makeDay(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2]); if (d) return d; }
      if ((m = /\b(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*\.?[\s-](\d{4}|\d{2})\b/i.exec(l)) && MONTHS.includes(m[2].toLowerCase())) { const d = makeDay(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]); if (d) return d; }
    }
    return null;
  }
  function findStore(lines) {
    const head = lines.slice(0, 5).filter(l => letters(l) >= 2 && !priceAtEnd(l));
    const i = head.findIndex(l => !/^\W*(?:welcome|thank|customer copy|receipt|see back|give us|survey)/i.test(l));
    if (i < 0) return { store: '', sure: false };
    const name = head[i].replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9'’.!)]+$/g, '').replace(/\s*(?:#|no\.?|store)\s*\d+.*$/i, '').trim() || head[i].trim();
    return { store: name.slice(0, 60), sure: i === 0 && !/\d{3,}/.test(name) && letters(name) >= name.length * 0.6 };
  }

  function parse(text, { today = dates.today() } = {}) {
    const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const unsure = new Set();
    /* An amount can be on the line after its label. */
    const amountFor = i => {
      const p = priceAtEnd(lines[i]);
      if (p) return p.cents;
      const next = lines[i + 1] && priceAtEnd(lines[i + 1]);
      return next && !letters(next.text) ? next.cents : null;
    };

    const { store, sure } = findStore(lines);
    if (!sure) unsure.add('store');
    const date = findDate(lines);
    if (!date || date > today || date < dates.addDays(today, -365)) unsure.add('date');

    let subtotalCents = null, taxCents = null, totalCents = null, subAt = -1, totalAt = -1, grand = false;
    lines.forEach((l, i) => {
      if (RE.subtotal.test(l)) { if (subtotalCents === null) { subtotalCents = amountFor(i); if (subtotalCents !== null) subAt = i; } return; }
      if (RE.total.test(l) && !RE.notTotal.test(l)) {
        const isGrand = /GRAND/i.test(l), c = amountFor(i);
        if (c !== null && c > 0 && (totalCents === null || (isGrand && !grand))) { totalCents = c; totalAt = i; grand = isGrand; }
        return;
      }
      if (RE.tax.test(l) && !RE.notTax.test(l) && !/TOTAL/i.test(l)) { const c = amountFor(i); if (c !== null) taxCents = (taxCents || 0) + c; }
    });
    if (taxCents === null) {     // only a "total tax" line
      const i = lines.findIndex(l => /TOTAL\s+TAX|TAX\s+TOTAL/i.test(l));
      if (i >= 0) taxCents = amountFor(i);
    }
    if (totalCents === null) {
      unsure.add('total');
      for (const l of lines) { const p = priceAtEnd(l); if (p && !/CHANGE|TENDER|\bCASH\b/i.test(l) && p.cents > (totalCents || 0)) totalCents = p.cents; }
    }

    const ends = [subAt, totalAt].filter(i => i >= 0);
    const end = ends.length ? Math.min(...ends) : lines.length;
    const items = [];
    let pending = '';                    // a name whose price is on the next line
    for (let i = 0; i < end; i++) {
      const l = lines[i];
      if (RE.subtotal.test(l) || RE.total.test(l) || (RE.tax.test(l) && !RE.notTax.test(l)) || (RE.pay.test(l) && priceAtEnd(l) && !ends.length)) { pending = ''; continue; }
      const p = priceAtEnd(l);
      if (!p) { pending = letters(l) >= 2 && !findDate([l]) ? l : ''; continue; }
      if (/(?:@|\bAT)$/i.test(p.text)) continue;      // "2 @ 1.99" is a price each, not a line's price
      let name = p.text;
      if ((RE.quantity.test(name) || letters(name) < 2) && pending) name = pending;
      pending = '';
      name = name.replace(/^(?:[A-Z]\s+)?\d{4,}\s+/, '').replace(/\s+\d{8,}(?:\s+[A-Z]{1,2})?$/i, '').replace(/\s{2,}/g, ' ').trim();
      if (p.cents) items.push({ description: name.slice(0, 100) || 'Item', amountCents: p.cents });
    }

    const sum = items.reduce((a, i) => a + i.amountCents, 0);
    if (subtotalCents !== null && taxCents !== null && totalCents !== null && subtotalCents + taxCents !== totalCents) { unsure.add('total'); unsure.add('tax'); }
    if (taxCents === null) unsure.add('tax');
    if (subtotalCents === null) unsure.add('subtotal');
    if (!items.length || totalCents === null || (sum !== subtotalCents && sum + (taxCents || 0) !== totalCents)) unsure.add('items');
    return { store, date, subtotalCents, taxCents, totalCents, items, unsure: [...unsure], rawText: String(text || '') };
  }

  SS.receipts = { parse, rowsFromBlocks, priceAtEnd };
})(globalThis);
