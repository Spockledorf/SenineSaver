/* Adding and editing a transaction, including splits, card payoffs and reviewing a receipt. */
(function (root) {
  'use strict';
  const SS = root.SS, { money, dates, model, need } = SS;
  const { $, $$, esc, icon, openForm, confirmBox, toast, chips, opt, categoryOptions, NEW, moneyInput, readMoney, actions } = SS.ui;

  /* A blank or unreadable box counts as nothing while typing; saving checks it properly. */
  const soft = t => money.parse(t) || 0;
  const plain = c => (c == null ? '' : money.plain(c));

  function draftFrom(L, o) {
    const today = dates.today(), t = o.id ? L.store.get(o.id) : null, r = o.receipt;
    if (t) {
      const rec = L.receipt(t);
      let items = rec ? rec.items : [];
      if (t.splitIds && !items.length) items = SS.budgetLines(L.store, t).map(l => ({ description: '', amountCents: Math.abs(l.cents), categoryId: l.categoryId }));
      return {
        id: t.id, old: t, type: t.type, amount: plain(t.amountCents), payee: t.payee, date: t.date, methodId: t.paymentMethodId || '', categoryId: t.categoryId || '', catTouched: true,
        isPaycheck: t.type === 'income' ? !!t.isPaycheck : true, note: t.note || '', split: !!t.splitIds,
        items: items.map(i => ({ description: i.description, price: plain(i.amountCents), categoryId: i.categoryId })),
        tax: rec && rec.taxCents ? plain(rec.taxCents) : '', fees: rec && rec.feesCents ? plain(rec.feesCents) : '', discount: rec && rec.discountCents ? plain(rec.discountCents) : '',
        picks: null, rec, unsure: new Set(),
      };
    }
    const d = {
      type: o.type || 'expense', amount: plain(o.amountCents), payee: o.payee || '', date: today, methodId: o.methodId || L.lastMethodId() || '', categoryId: o.categoryId || '', catTouched: !!o.categoryId,
      isPaycheck: true, note: '', split: !!o.items, items: (o.items || []).map(i => ({ description: i.description, price: plain(i.amountCents), categoryId: i.categoryId })), tax: '', fees: '', discount: '', picks: null, unsure: new Set(),
    };
    if (r) {
      const p = r.parsed, map = { store: 'payee', total: 'amount' };
      Object.assign(d, { amount: plain(p.totalCents), payee: p.store, date: p.date || today, tax: plain(p.taxCents), subtotal: plain(p.subtotalCents), photo: r.photo, parsed: p,
        items: p.items.map(i => ({ description: i.description, price: plain(i.amountCents), categoryId: null })), unsure: new Set(p.unsure.map(u => map[u] || u)) });
      d.categoryId = L.suggestCategory(d.payee) || '';
    }
    return d;
  }

  function editTransaction(o = {}) {
    const L = SS.app.L;
    if (o.id && !L.store.get(o.id)) { toast('That transaction was deleted.'); return Promise.resolve(); }
    const d = draftFrom(L, o);
    if (d.type === 'cardPayoff' && !d.id) pickCard(L, d, o.methodId);
    const review = !!d.photo;

    return openForm({
      title: review ? 'Review receipt' : d.id ? 'Edit transaction' : 'Add transaction', wide: review || d.split,
      body: review ? `<div class="review"><div class="photo"><img src="${esc(d.photo.webPath)}" alt="Your receipt"></div><div id="ed"></div></div>` : '<div id="ed"></div>',
      extra: d.id ? '<button type="button" class="btn danger left" data-extra="delete">Delete</button>' : '',
      onOpen(form, dlg) {
        const draw = focus => {
          $('#ed', form).innerHTML = body(L, d);
          dlg.classList.toggle('wide', review || d.split);
          if (d.split) $('#sum', form).innerHTML = sums(L, d);
          if (focus) { const el = $(focus, form); if (el) el.focus(); }
        };
        draw();
        if (!SS.native.on || !review) { const a = form.elements.amount; if (a && !d.amount) a.focus(); }
        /* "Add category…" in any of the category lists: makes one and picks it there. */
        const addCategory = async x => {
          const { item } = x.dataset, diff = x.id === 'diff-cat', id = await SS.ui.categoryForm();
          if (id && item !== undefined) d.items[+item].categoryId = id;
          else if (id && !diff) { d.categoryId = id; d.catTouched = true; }
          draw(diff ? '#diff-cat' : item !== undefined ? `[data-item="${item}"][data-key=categoryId]` : '[name=categoryId]');
          if (id && diff && $('#diff-cat', form)) $('#diff-cat', form).value = id;
        };
        form.addEventListener('input', e => {
          const x = e.target, n = x.name;
          if (x.tagName === 'SELECT' && x.value === NEW) return addCategory(x);
          if (x.id === 'diff-cat') return;       // redrawing the totals would undo the choice
          if (n === 'type') { d.type = x.value; if (d.type === 'cardPayoff') pickCard(L, d); else if (d.type !== 'income' && !L.store.get(d.methodId)) d.methodId = L.lastMethodId() || ''; return draw('[name=type]:checked'); }
          if (x.dataset.item !== undefined) { const it = d.items[+x.dataset.item]; it[x.dataset.key] = x.value || (x.dataset.key === 'categoryId' ? null : ''); }
          else if (n === 'paymentMethodId') { d.methodId = x.value; if (d.type === 'cardPayoff') { pickCard(L, d, x.value); return draw('[name=paymentMethodId]:checked'); } }
          else if (n === 'isPaycheck') d.isPaycheck = x.checked;
          else if (n === 'pick') {
            if (x.checked) d.picks.add(x.value); else d.picks.delete(x.value);
            d.amount = plain(L.card(d.methodId, { ignore: d.id }).purchases.filter(p => d.picks.has(p.transactionId)).reduce((a, p) => a + p.remainingCents, 0));
            form.elements.amount.value = d.amount;
          } else if (n === 'categoryId') { d.categoryId = x.value; d.catTouched = !!x.value; if (d.split) return draw('[name=categoryId]'); }
          else if (['amount', 'payee', 'date', 'note', 'tax', 'fees', 'discount', 'subtotal'].includes(n)) {
            d[n] = x.value;
            if (n === 'payee' && !d.catTouched && form.elements.categoryId) { const c = L.suggestCategory(d.payee); if (c) { d.categoryId = c; form.elements.categoryId.value = c; } }
          }
          if (d.unsure.delete(n)) { x.classList.remove('unsure'); const note = x.parentElement.querySelector('.unsure-note'); if (note) note.remove(); }
          if (d.split && $('#sum', form)) $('#sum', form).innerHTML = sums(L, d);
        });
        form.addEventListener('click', async e => {
          const b = e.target.closest('[data-ed]');
          if (!b) return;
          const what = b.dataset.ed;
          if (what === 'split-on') { d.split = true; if (!d.items.length) d.items.push(blank(), blank()); draw('[data-item="0"]'); }
          else if (what === 'split-off') { d.split = false; if (!d.categoryId) d.categoryId = (d.items.find(i => i.categoryId) || {}).categoryId || ''; draw('[name=categoryId]'); }
          else if (what === 'item-add') { d.items.push(blank()); draw(`[data-item="${d.items.length - 1}"]`); }
          else if (what === 'item-rm') { d.items.splice(+b.dataset.i, 1); draw('[data-ed=item-add]'); }
          else if (what === 'diff') {
            const cat = $('#diff-cat', form).value; if (!cat) { toast('Pick a category for the difference.'); return; }
            d.items.push({ description: 'Difference', price: plain(work(d).differenceCents), categoryId: cat }); draw('#sum');
          } else if (what === 'picks') { d.picks = d.picks ? null : new Set(); if (!d.picks) pickCard(L, d, d.methodId); else d.amount = ''; draw('[name=pick]'); }
          else if (what === 'add-method') { const id = await SS.ui.methodForm(null, d.type === 'cardPayoff' ? 'credit' : undefined); if (id && id !== true) { d.methodId = id; if (d.type === 'cardPayoff') pickCard(L, d, id); draw(); } }
          else if (what === 'photo') SS.native.showPhoto(d.rec.id);
          else if (what === 'photo-rm') { if (await confirmBox({ title: 'Delete this photo?', body: 'The transaction stays.', ok: 'Delete photo', danger: true })) { await SS.native.dropPhoto(d.rec.id); draw(); } }
        });
      },
      onSubmit: () => save(L, d),
      onExtra: async () => {
        if (!(await confirmBox({ title: 'Delete this transaction?', body: `${d.old.payee}, ${money.fmt(d.old.amountCents)}. This can’t be undone.`, ok: 'Delete', danger: true }))) return false;
        await L.deleteTransaction(d.id);
        if (d.old.receiptId) await SS.native.dropPhoto(d.old.receiptId);
        toast('Transaction deleted.');
      },
    }).then(async tx => {
      if (tx && tx.isPaycheck && tx.askTithing) await tithingDialog(L, tx.id);
      if (d.photo && !(tx && tx.id)) await SS.native.discard(d.photo);
      return tx;
    });
  }
  const blank = () => ({ description: '', price: '', categoryId: null });

  /* Starts a payoff on a card with everything that's Ready to pay. */
  function pickCard(L, d, id) {
    const states = L.methods({ archived: true }).filter(m => m.kind === 'credit').map(m => L.card(m.id, { ignore: d.id }));
    const s = states.find(x => x.card.id === id) || states.find(x => x.readyCents) || states.find(x => x.owedCents) || states[0];
    d.methodId = s ? s.card.id : ''; d.picks = null;
    if (s && !(d.old && d.old.paymentMethodId === d.methodId)) d.amount = s.readyCents ? plain(s.readyCents) : '';
  }

  /* ---------------- the form ---------------- */
  function body(L, d) {
    const type = d.type, un = n => (d.unsure.has(n) ? ' unsure' : ''), note = n => (d.unsure.has(n) ? '<span class="unsure-note">Check this one</span>' : '');
    const methods = L.methods().filter(m => (type === 'income' ? m.kind !== 'credit' : type === 'cardPayoff' ? m.kind === 'credit' : true));
    const cur = d.methodId && L.store.get(d.methodId);
    if (cur && cur.archived && (type !== 'income' || cur.kind !== 'credit') && (type !== 'cardPayoff' || cur.kind === 'credit')) methods.push(cur);
    const methodBlock = (label, list) => `<fieldset class="block"><legend>${label}</legend>${list.length ? chips('paymentMethodId', list.map(m => (m.id ? [m.id, m.name] : m)), d.methodId || '') : `<p class="hint">${type === 'cardPayoff' ? 'You haven’t added a credit card yet.' : 'You haven’t added a way to pay yet.'}</p><button type="button" class="btn small" style="margin-top:8px" data-ed="add-method">Add ${type === 'cardPayoff' ? 'a credit card' : 'a payment method'}</button>`}</fieldset>`;
    const top = d.photo ? '' : chips('type', Object.entries(model.TYPE_LABEL), type);
    const amount = `<label class="field amount">${d.photo ? 'Total' : 'Amount'}${moneyInput('amount', null, `class="${un('amount')}" enterkeyhint="next"`).replace('value=""', `value="${esc(d.amount)}"`)}${note('amount')}</label>`;
    const date = `<label class="field">Date<input type="date" name="date" value="${esc(d.date)}" class="${un('date')}">${note('date')}</label>`;
    const payee = label => `<label class="field">${label}<input type="text" name="payee" list="payees" maxlength="200" value="${esc(d.payee)}" class="${un('payee')}">${note('payee')}</label>`;
    const list = `<datalist id="payees">${[...new Map(L.store.all('Transaction').filter(t => t.type !== 'cardPayoff').map(t => [t.payee.toLowerCase(), t.payee])).values()].sort().map(p => `<option value="${esc(p)}">`).join('')}</datalist>`;
    const noteBox = `<label class="field">Note (optional)<textarea name="note" maxlength="2000">${esc(d.note)}</textarea></label>`;

    if (type === 'cardPayoff') return `${top}${methodBlock('Card you paid', methods)}${d.methodId ? owes(L, d) : ''}${amount}${d.methodId ? picks(L, d) : ''}${date}${noteBox}`;
    if (type === 'income') {
      return `${top}${amount}${payee('From')}<label class="check"><input type="checkbox" name="isPaycheck"${d.isPaycheck ? ' checked' : ''}><span>This is a paycheck. Set aside ${L.settings().tithingRatePercent}% for ${esc(L.categoryName(model.FIXED.tithing))}.</span></label>
        ${date}${methods.length ? methodBlock('Paid into (optional)', [['', 'Not set'], ...methods]) : ''}${noteBox}`;
    }
    const cat = `<label class="field">${d.split ? 'Category for items you don’t move' : type === 'refund' ? 'Category of the original purchase' : 'Category'}<select name="categoryId">${categoryOptions(L, d.categoryId, { add: true })}</select></label>`;
    const captured = d.photo && !d.split ? `<div class="two"><label class="field">Subtotal<input type="text" inputmode="decimal" name="subtotal" value="${esc(d.subtotal)}" class="${un('subtotal')}">${note('subtotal')}</label><label class="field">Tax<input type="text" inputmode="decimal" name="tax" value="${esc(d.tax)}" class="${un('tax')}">${note('tax')}</label></div>` : '';
    return `${top}${amount}${payee('Payee')}${captured}${cat}
      ${d.split ? split(L, d) : `<button type="button" class="textbtn" data-ed="split-on">Split between categories</button>`}
      ${methodBlock(type === 'refund' ? 'Refunded to' : 'Paid with', methods)}${date}${noteBox}${receiptBits(d)}${list}`;
  }

  function split(L, d) {
    const rows = d.items.map((it, i) => `<div class="item"><input type="text" data-item="${i}" data-key="description" value="${esc(it.description)}" placeholder="Item" aria-label="Item ${i + 1}" maxlength="200">
      <input type="text" inputmode="decimal" data-item="${i}" data-key="price" value="${esc(it.price)}" placeholder="0.00" aria-label="Price of item ${i + 1}" style="text-align:right">
      <select data-item="${i}" data-key="categoryId" aria-label="Category of item ${i + 1}">${opt('', d.categoryId ? L.categoryName(d.categoryId) : 'Same as above', !it.categoryId)}${categoryOptions(L, it.categoryId, { blank: '', add: true, except: d.categoryId && it.categoryId !== d.categoryId ? d.categoryId : undefined })}</select>
      <button type="button" class="iconbtn" data-ed="item-rm" data-i="${i}" aria-label="Remove item ${i + 1}">${icon('x')}</button></div>`).join('');
    const box = (n, l) => `<label>${l}<input type="text" inputmode="decimal" name="${n}" value="${esc(d[n])}" placeholder="0.00"${d.unsure.has(n) ? ' class="unsure"' : ''}></label>`;
    return `<div class="items"><div class="goal-top"><h3>Items</h3><button type="button" class="textbtn" data-ed="split-off">Don’t split</button></div>
      ${d.unsure.has('items') ? '<span class="unsure-note">Check the items. They may not all have been read correctly.</span>' : ''}${rows}
      <button type="button" class="btn small" style="margin-top:12px" data-ed="item-add">${icon('plus')}Add item</button>
      <div class="extras">${box('tax', 'Tax')}${box('fees', 'Fees and tip')}${box('discount', 'Discount')}</div><div id="sum" role="status"></div></div>`;
  }
  const filled = d => d.items.filter(i => i.description.trim() || i.price.trim());
  const work = d => SS.split.work({ totalCents: soft(d.amount), items: filled(d).map(i => ({ amountCents: soft(i.price), categoryId: i.categoryId || d.categoryId || '' })), taxCents: soft(d.tax), feesCents: soft(d.fees), discountCents: soft(d.discount) });
  function sums(L, d) {
    const w = work(d), off = w.differenceCents;
    const lines = w.splits.map(s => `<li><span>${s.categoryId ? esc(L.categoryName(s.categoryId)) : 'No category yet'}</span><b>${money.fmt(s.amountCents)}</b></li>`).join('');
    const extra = soft(d.tax) + soft(d.fees) - soft(d.discount);
    if (!off) return `<div class="sum"><ul>${lines}</ul>${extra ? '<p class="hint">Tax, fees and discounts are shared out by price.</p>' : ''}</div>`;
    return `<div class="sum off"><p><strong>${money.fmt(Math.abs(off))} ${off > 0 ? 'of the total isn’t in the items yet' : 'more in the items than the total'}.</strong> Fix the items, or put the difference in a category.</p>
      <div class="btnrow"><select id="diff-cat" aria-label="Category for the difference">${categoryOptions(L, d.categoryId, { add: true })}</select><button type="button" class="btn small" data-ed="diff">Add the difference</button></div></div>`;
  }

  function owes(L, d) {
    const s = L.card(d.methodId, { ignore: d.id });
    return `<p class="hint">${money.fmt(s.readyCents)} ready to pay, ${money.fmt(s.waitingCents)} waiting to post.${s.creditCents ? ` The card has ${money.fmt(s.creditCents)} of credit.` : ''}</p>`;
  }
  function picks(L, d) {
    const s = L.card(d.methodId, { ignore: d.id }), due = s.purchases.filter(p => p.remainingCents);
    if (!due.length) return '';
    if (!d.picks) return `<p class="hint">Covers the oldest purchases first.</p><button type="button" class="textbtn" data-ed="picks">Choose purchases</button>`;
    return `<fieldset class="block"><legend>Purchases this covers</legend><ul class="picks">${due.map(p => `<li><label class="check"><input type="checkbox" name="pick" value="${p.transactionId}"${d.picks.has(p.transactionId) ? ' checked' : ''}><span>${esc(p.tx.payee)} <span class="muted">${esc(dates.dayShort(p.tx.date))}</span></span><span>${money.fmt(p.remainingCents)}</span></label></li>`).join('')}</ul><button type="button" class="textbtn" data-ed="picks">Cover the oldest first instead</button></fieldset>`;
  }
  function receiptBits(d) {
    const raw = d.rec && d.rec.rawText, has = d.rec && SS.native.hasPhoto(d.rec.id);
    if (!raw && !has) return '';
    return `<div class="block">${has ? '<div class="btnrow" style="margin-top:14px"><button type="button" class="btn small" data-ed="photo">View receipt photo</button><button type="button" class="textbtn danger" data-ed="photo-rm">Delete photo</button></div>' : ''}
      ${raw ? `<details style="margin-top:12px"><summary class="muted">Text read from the receipt</summary><pre style="white-space:pre-wrap;font-size:14px">${esc(raw)}</pre></details>` : ''}</div>`;
  }

  /* ---------------- saving ---------------- */
  async function save(L, d) {
    const spending = d.type === 'expense' || d.type === 'refund';
    const input = { id: d.id, type: d.type, date: d.date, payee: d.payee, amountCents: readMoney(d.amount, 'amount'), paymentMethodId: d.methodId || null, note: d.note, categoryId: d.categoryId || null };
    if (d.type === 'cardPayoff') {
      if (d.old && d.old.type !== 'cardPayoff') input.payee = '';
      if (d.picks) { need(d.picks.size, 'Choose at least one purchase, or cover the oldest first.', 'pick'); input.picked = [...d.picks]; }
    }
    if (d.type === 'income') {
      input.isPaycheck = d.isPaycheck;
      /* Tithing the user set by hand survives an edit; otherwise it follows the amount. */
      if (d.old && d.old.isPaycheck && d.old.tithingCents !== L.tithingFor(d.old.amountCents)) input.tithingCents = Math.min(d.old.tithingCents, input.amountCents);
    }
    if (spending && d.split) {
      const items = filled(d).map(i => { const amountCents = money.parse(i.price); need(amountCents !== null, `Enter a price for ${i.description.trim() || 'every item'}.`, 'split'); return { description: i.description, amountCents, categoryId: i.categoryId || d.categoryId || null }; });
      input.split = { items, taxCents: readMoney(d.tax, 'tax', 0), feesCents: readMoney(d.fees, 'fees', 0), discountCents: readMoney(d.discount, 'discount', 0) };
    }
    if (d.parsed) input.receipt = { subtotalCents: readMoney(d.subtotal, 'subtotal', null), taxCents: readMoney(d.tax, 'tax', null), rawText: d.parsed.rawText, items: d.split ? undefined : filled(d).map(i => ({ description: i.description, amountCents: soft(i.price) })) };

    const o = d.old, changed = !o || o.date !== input.date || o.amountCents !== input.amountCents || o.payee !== SS.clean(input.payee);
    const twin = changed && input.payee && L.findDuplicate(input);
    if (twin && !(await confirmBox({ title: 'Save this again?', body: `You already have ${twin.payee} for ${money.fmt(twin.amountCents)} on ${dates.dayLabel(twin.date)}. If it’s the same one, don’t save it twice.`, ok: 'Save anyway', cancel: 'Go back' }))) return false;

    const tx = await L.saveTransaction(input);
    if (d.photo) await SS.native.keepPhoto(tx.receiptId, d.photo);
    toast(d.id ? 'Changes saved.' : `${model.TYPE_LABEL[tx.type]} saved.`);
    return { ...tx, askTithing: tx.isPaycheck && (!o || !o.isPaycheck || o.amountCents !== tx.amountCents) };
  }

  function tithingDialog(L, id) {
    const t = L.store.get(id), name = L.categoryName(model.FIXED.tithing);
    return openForm({
      title: `${name} set aside`, ok: 'Done', cancel: '',
      body: `<p>From this ${money.fmt(t.amountCents)} paycheck. The rest goes to To assign.</p><label class="field amount">${esc(name)}${moneyInput('tithing', t.tithingCents)}</label><p class="hint" id="rest"></p>`,
      onOpen(form) { const rest = () => { const c = money.parse(form.tithing.value); $('#rest', form).textContent = c === null || c < 0 || c > t.amountCents ? '' : `${money.fmt(t.amountCents - c)} goes to To assign.`; }; form.addEventListener('input', rest); rest(); },
      onSubmit: async v => { const c = readMoney(v.tithing, 'tithing'); if (c !== t.tithingCents) await L.setTithing(id, c); },
    });
  }

  actions.add = () => editTransaction();
  actions.payoff = a => editTransaction({ type: 'cardPayoff', methodId: a.dataset.card });
  actions.give = a => {
    const L = SS.app.L, owed = +a.dataset.cents, fast = L.fastUsual(Infinity);
    return editTransaction({ categoryId: model.FIXED.tithing, amountCents: owed + fast, ...(fast ? { items: L.giftParts(owed + fast, fast) } : {}) });
  };
  actions.snap = () => SS.native.snap();
  SS.ui.editTransaction = editTransaction;
})(globalThis);
