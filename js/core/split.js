(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { money } = SS;

  /* items: [{amountCents, categoryId}]. Returns how far the items, tax, fees and discount are from
     the total, and each category's share once tax, fees and discounts are spread over them. */
  function work({ totalCents, items, taxCents = 0, feesCents = 0, discountCents = 0 }) {
    const byCat = new Map();
    let sum = 0;
    for (const i of items) { byCat.set(i.categoryId, (byCat.get(i.categoryId) || 0) + i.amountCents); sum += i.amountCents; }
    const extra = taxCents + feesCents - discountCents;
    const differenceCents = totalCents - (sum + extra);
    const cats = [...byCat.entries()];
    const shares = money.spread(extra, cats.map(c => c[1]));
    const splits = cats.map(([categoryId, cents], i) => ({ categoryId, amountCents: cents + shares[i] })).filter(s => s.amountCents !== 0);
    return { itemsCents: sum, differenceCents, splits };
  }

  SS.split = { work };
})(globalThis);
