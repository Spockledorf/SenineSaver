/* Importing bank and card statements: choose PDFs, check what was read, add it all at once.
   The rules are in js/core/statements.js. Nothing is sent anywhere; the PDF is read right here. */
(function (root) {
  'use strict';
  const SS = root.SS, { money, dates, statements: S } = SS, { $, $$, esc, icon, views, actions, state, opt, NEW, addOption, toast, friendly, confirmBox } = SS.ui;
  const MAX_PAGES = 80;
  const I = state.import = { docs: [], entries: [], before: 'move', only: false, busy: false, errors: [], done: null };

  /* ---------------- reading a PDF ---------------- */
  /* The PDF reader (Mozilla's pdf.js) is large, so it's only loaded the first time it's needed. */
  let loading;
  function reader() {
    loading = loading || new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'js/vendor/pdf.js';
      s.onload = () => ok(root.pdfjsLib);
      s.onerror = () => { loading = null; s.remove(); no(new SS.RuleError('The PDF reader didn’t load. Check your internet connection and try again.')); };
      document.head.append(s);
    });
    return loading;
  }
  async function readPdf(file) {
    const lib = await reader(), bytes = await file.arrayBuffer();
    const task = lib.getDocument({ data: new Uint8Array(bytes.slice(0)), verbosity: 0, isEvalSupported: false, useWasm: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false });
    try {
      const pdf = await task.promise, pages = [];
      if (pdf.numPages > MAX_PAGES) throw new SS.BadData(`That PDF has ${pdf.numPages} pages. Statements are shorter, so it wasn’t read.`);
      for (let n = 1; n <= pdf.numPages; n++) {
        const t = await (await pdf.getPage(n)).getTextContent();
        /* Skips text printed sideways in the margins. */
        pages.push(t.items.filter(i => i.str && Math.abs(i.transform[1]) < 0.01).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })));
      }
      const at = [], d = S.read(S.lines(pages, at));
      return Object.assign(d, { pdf: bytes, at });        // kept to show the page when something needs correcting
    } catch (e) {
      if (e.name === 'PasswordException') throw new SS.BadData('That PDF has a password. Save a copy without one, then try again.');
      if (e.name === 'InvalidPDFException') throw new SS.BadData('That file isn’t a PDF, or it’s damaged.');
      throw e;
    } finally { task.destroy().catch(() => {}); }
  }

  async function take(files) {
    if (I.busy || !files.length) return;
    I.busy = true; I.errors = []; I.done = null; SS.app.render();
    for (const f of files) {
      try {
        const d = await readPdf(f);
        if (I.docs.some(x => x.kind === d.kind && x.last4 === d.last4 && x.start === d.start && x.end === d.end && x.rows.filter(r => !r.id).length === d.rows.length)) throw new SS.BadData('That statement is already in the list.');
        d.methodId = S.accountFor(SS.app.L, d); d.debitId = S.debitFor(SS.app.L, d);
        I.docs.push(d);
      } catch (e) { I.errors.push([f.name, friendly(e)]); }
    }
    I.busy = false;
    replan(); SS.app.render();
  }
  function replan() {
    const kept = new Map(I.entries.filter(e => e.touched).map(e => [e.id, e.as]));
    I.entries = S.plan(SS.app.L, I.docs, kept, new Map(I.entries.filter(e => e.debitSet).map(e => [e.id, e.debit])), new Map(I.entries.filter(e => e.fastSet).map(e => [e.id, e.fast])));
  }

  SS.ui.importing = { reader, replan };

  /* ---------------- the list ---------------- */
  function choices(L, e) {
    const d = I.docs[e.doc], cat = e.as.startsWith('cat:') ? e.as.slice(4) : '';
    const cats = L.tree().filter(g => g.cats.length).map(g => `<optgroup label="${e.out ? '' : 'Refund to '}${esc(g.group.name)}">${g.cats.map(c => opt('cat:' + c.id, c.name, c.id === cat)).join('')}</optgroup>`).join('');
    const pays = d.kind === 'card' ? (e.out ? [] : [['payoff:' + (e.as.startsWith('payoff:') ? e.as.slice(7) : d.methodId || ''), 'Card payoff']]) : e.out ? L.methods().filter(m => m.kind === 'credit').map(m => ['payoff:' + m.id, `Payoff of ${m.name}`]) : e.opening ? [['income', 'Starting money']] : [['paycheck', 'Paycheck'], ['income', 'Other income']];
    const owed = e.opening && e.out && S.balanceCategory(L), first = owed && !L.store.get(owed.id) ? opt('cat:' + owed.id, owed.name, cat === owed.id) : '';
    const gift = e.out && !e.opening && L.fastCategory() ? opt('gift', `${L.categoryName(SS.model.FIXED.tithing)} and ${L.fastCategory().name.toLowerCase()}`, e.as === 'gift') : '';
    return opt('', 'Pick a category', !e.as) + first + opt('skip', 'Don’t add', e.as === 'skip') + gift + pays.map(([v, l]) => opt(v, l, v === e.as)).join('') + cats + addOption();
  }
  const row = (L, e, i) => `<li class="imp${e.as ? '' : ' need'}${e.as === 'skip' ? ' off' : ''}${e.as.startsWith('payoff:') ? ' payoff' : ''}"><span class="when">${esc(dates.dayShort(e.date))}</span><span class="who">${esc(e.payee)}<span class="sub">${esc(e.why || e.text)}${!e.opening ? '' : e.out ? '. Keep this, or the app will show too little owed on the card.' : '. Keep this, or the budget will be short by this much.'}</span><button type="button" class="fixit" data-act="imp-fix" data-id="${i}">Correct<span class="sr"> ${esc(e.payee)}, ${esc(dates.dayShort(e.date))}, ${money.fmt(e.cents)}</span></button></span><span class="amt">${e.out ? '' : '+'}${money.fmt(e.cents)}</span>
    <select data-imp="${i}" aria-label="What to do with ${esc(e.payee)}, ${esc(dates.dayShort(e.date))}, ${money.fmt(e.cents)}">${choices(L, e)}</select>${e.as === 'gift' ? `<label class="gift"><span>${esc(L.fastCategory().name)}</span><input type="text" inputmode="decimal" data-imp-fast="${i}" value="${money.plain(e.fast)}"><span class="sub">${money.fmt(e.cents - e.fast)} to ${esc(L.categoryName(SS.model.FIXED.tithing))}</span></label>` : ''}${I.docs[e.doc].debitId && e.out ? `<label class="check debit"><input type="checkbox" data-imp-debit="${i}"${e.debit ? ' checked' : ''}><span>Paid with ${esc(L.store.get(I.docs[e.doc].debitId).name)}</span></label>` : ''}</li>`;

  function account(L, d, i) {
    const list = L.methods().filter(m => (d.kind === 'card' ? m.kind === 'credit' : m.kind === 'ach' || m.kind === 'debit'));
    return `<label class="field">${d.kind === 'card' ? 'Which card is this?' : 'Which account is this?'}<select data-imp-account="${i}">${opt('', 'Pick one', !d.methodId)}${list.map(m => opt(m.id, m.name, m.id === d.methodId)).join('')}${d.kind === 'bank' ? opt('none', 'Savings, or one I don’t pay from', d.methodId === 'none') : ''}${opt('new', 'Add a new one…', false)}</select></label>${debitBox(L, d, i)}`;
  }
  /* A debit card spends the same money as its checking account, but can be its own payment method. */
  function debitBox(L, d, i) {
    if (d.kind !== 'bank' || !d.methodId || d.methodId === 'none') return '';
    return `<label class="field">Debit card for this account<select data-imp-debit-card="${i}">${opt('', 'No card', !d.debitId)}${S.debitCards(L, d).map(m => opt(m.id, m.name, m.id === d.debitId)).join('')}${opt('new', 'Add a new one…', false)}</select></label>
      ${d.debitId ? '<p class="hint">Purchases the statement marks as debit card are checked below. Check or uncheck any that are wrong.</p>' : `<p class="hint">Everything here goes under ${esc((L.store.get(d.methodId) || {}).name)}.</p>`}`;
  }
  function checkLine(d) {
    if (d.off === 0) return `<p class="ok">${icon('check')}Everything read adds up to the closing balance of ${money.fmt(d.closing)}.</p>`;
    return `<p class="warn">${d.off === null ? 'This statement’s balances weren’t found, so check the list against it, or tap Balances to enter them.' : `This doesn’t add up: it’s off by ${money.fmt(Math.abs(d.off))}. Something may be missing or read wrong, such as a fee or interest. Tap View PDF to compare, then correct what’s wrong.`}</p>`;
  }
  function counts() {
    const start = S.earlier(SS.app.L, I.docs, I.entries), left = start && I.before === 'skip' ? start.start.date : '';
    const live = I.entries.filter(e => e.as !== 'skip' && !(left && e.date < left));
    return { add: live.length, need: live.filter(e => !e.as).length };
  }
  function bar() {
    const c = counts();
    return `<span role="status">${c.add ? `${c.add} to add${c.need ? `, <strong>${c.need} still ${c.need === 1 ? 'needs' : 'need'} a category</strong>` : ''}` : 'Nothing new to add'}</span>
      <button type="button" class="btn primary" data-act="imp-add"${c.add ? '' : ' disabled style="cursor:default"'}>Add to budget</button>`;
  }
  function beforeBox() {
    const b = S.earlier(SS.app.L, I.docs, I.entries);
    if (!b) return '';
    return `<fieldset class="block early"><legend>${b.count} ${b.count === 1 ? 'transaction is' : 'transactions are'} from before your budget started</legend>
      <p class="hint">Your ${money.fmt(b.start.amountCents)} of starting money, entered for ${esc(dates.dayLabel(b.start.date))}, already reflects them.</p>
      <label class="check"><input type="radio" name="imp-before" data-imp-set="before" value="move"${I.before === 'move' ? ' checked' : ''}><span>Add them, and start the budget earlier<br><span class="muted">${b.amountCents > 0 ? `Starting money becomes ${money.fmt(b.amountCents)} on ${esc(dates.dayLabel(b.date))}, so nothing is counted twice.` : 'This won’t work here: more came in than your starting money.'}</span></span></label>
      <label class="check"><input type="radio" name="imp-before" data-imp-set="before" value="skip"${I.before === 'skip' ? ' checked' : ''}><span>Leave them out</span></label></fieldset>`;
  }

  views.import = {
    title: 'Import statements', icon: 'import', more: true,
    render(L) {
      const pick = `<label class="btn${I.docs.length ? '' : ' primary'} filebtn">${icon('plus')}${I.docs.length ? 'Add another PDF' : 'Choose PDFs'}<input type="file" accept="application/pdf,.pdf" multiple data-imp-file></label>`;
      const errors = I.errors.map(([n, m]) => `<div class="banner" role="alert"><span><strong>${esc(n)}</strong><br>${esc(m)}</span></div>`).join('');
      const head = '<div class="head"><h1>Import statements</h1></div>';
      if (I.done) return `${head}<p role="status">Added ${I.done.count} ${I.done.count === 1 ? 'transaction' : 'transactions'}.</p><div class="btnrow" style="margin-top:16px"><a class="btn primary" style="text-decoration:none" href="#transactions">See transactions</a><button type="button" class="btn" data-act="imp-undo">Undo</button><button type="button" class="btn" data-act="imp-more">Import more</button></div>`;
      const intro = I.docs.length ? '' : '<p>Choose bank or credit card statements saved as PDFs. You can pick several at once, and check everything before it’s added.</p><p class="hint">They’re read on this device and never uploaded.</p>';
      if (I.busy) return `${head}<p role="status">Reading…</p>`;
      if (!I.docs.length) return `${head}${intro}<div class="btnrow drop" style="margin-top:16px">${pick}</div><div style="margin-top:16px">${errors}</div>`;
      const at = new Map(I.entries.map((e, i) => [e, i]));
      return `${head}${errors}${beforeBox()}
        <label class="check" style="margin-top:14px"><input type="checkbox" data-imp-set="only"${I.only ? ' checked' : ''}><span>Only show the ones that need a category</span></label>
        ${I.docs.map((d, i) => {
    const mine = I.entries.filter(e => e.doc === i && (!I.only || !e.as)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return `<section class="sect"><div class="head" style="margin-bottom:6px"><h2>${esc(S.accountName(d))}</h2><span class="muted">${esc(dates.dayLabel(d.start))} to ${esc(dates.dayLabel(d.end))}</span><span class="grow"></span><button type="button" class="btn small" data-act="imp-remove" data-id="${i}">Remove<span class="sr"> ${esc(S.accountName(d))}</span></button></div>
          ${checkLine(d)}<div class="btnrow" style="margin:10px 0 14px"><button type="button" class="btn small${d.off === 0 ? '' : ' primary'}" data-act="imp-view" data-id="${i}">View PDF</button><button type="button" class="btn small" data-act="imp-missing" data-id="${i}">Add a missing one</button><button type="button" class="btn small" data-act="imp-balances" data-id="${i}">Balances</button></div>${account(L, d, i)}<ul class="imps">${mine.map(e => row(L, e, at.get(e))).join('') || '<li class="empty">Nothing here needs a category.</li>'}</ul></section>`;
  }).join('')}
        <div class="btnrow" style="margin-top:18px">${pick}</div>
        <div class="impbar" id="impbar">${bar()}</div>`;
    },
  };

  /* ---------------- choosing ---------------- */
  function set(i, as) {
    const e = I.entries[i], li = $(`[data-imp="${i}"]`);
    e.as = as; e.touched = true;
    if (li) { li.value = as; li.closest('li').classList.toggle('need', !as); li.closest('li').classList.toggle('off', as === 'skip'); li.closest('li').classList.toggle('payoff', as.startsWith('payoff:')); }
  }
  const showBar = () => { const el = $('#impbar'); if (el) el.innerHTML = bar(); };
  document.addEventListener('change', async e => {
    const x = e.target, k = x.dataset || {};
    if (state.drawing) return;
    if (k.impFile !== undefined) return take([...x.files]);
    if (k.impSet === 'only') { I.only = x.checked; return SS.app.render(); }
    if (k.impSet === 'before') { I.before = x.value; return showBar(); }
    if (k.imp !== undefined) {
      const i = +k.imp, me = I.entries[i];
      let as = x.value;
      if (as === NEW) {
        x.value = me.as;
        const id = await SS.ui.categoryForm();
        if (!id) return;
        as = 'cat:' + id;          // saving it redrew the list, so it can be picked now
        const again = $(`[data-imp="${i}"]`); if (again) again.focus();
      }
      const redraw = as === 'gift' || me.as === 'gift';
      if (as === 'gift' && me.fast === undefined) me.fast = SS.app.L.fastUsual(me.cents);
      set(i, as);
      const like = as.startsWith('cat:') ? I.entries.map((o, n) => n).filter(n => !I.entries[n].as && I.entries[n].key === me.key && I.entries[n].out === me.out) : [];
      if (like.length) toast(`${like.length} more from ${me.payee}.`, { action: 'Same for all', onAction: () => { like.forEach(n => { if (!I.entries[n].as) set(n, as); }); showBar(); } });
      if (redraw || $('.early') || S.earlier(SS.app.L, I.docs, I.entries)) SS.app.render(); else showBar();
      return;
    }
    if (k.impFast !== undefined) {
      const o = I.entries[+k.impFast], c = money.parse(x.value);
      if (c === null || c < 0 || c > o.cents) { x.value = money.plain(o.fast); return toast(`Enter an amount from $0 to ${money.fmt(o.cents)}.`); }
      o.fast = c; o.fastSet = o.touched = true; x.defaultValue = x.value;
      return SS.app.render();
    }
    if (k.impDebit !== undefined) { const o = I.entries[+k.impDebit]; o.debit = x.checked; o.debitSet = true; return; }
    if (k.impDebitCard !== undefined) {
      const d = I.docs[+k.impDebitCard]; let v = x.value;
      if (v === 'new') {
        x.value = d.debitId || '';
        const id = await SS.ui.methodForm(null, 'debit');
        if (!id || id === true) return;
        v = id;
      }
      for (const o of I.docs) if (o === d || (d.last4 && o.kind === d.kind && o.last4 === d.last4)) o.debitId = v;
      replan(); SS.app.render();
      return;
    }
    if (k.impAccount !== undefined) {
      const d = I.docs[+k.impAccount]; let v = x.value;
      if (v === 'new') {
        x.value = d.methodId || '';
        const id = await SS.ui.methodForm(null, d.kind === 'card' ? 'credit' : 'ach');
        if (!id || id === true) return;
        v = id;
      }
      /* Two statements from the same account are always the same payment method. */
      for (const o of I.docs) if (o === d || (d.last4 && o.kind === d.kind && o.last4 === d.last4)) { o.methodId = v; o.debitId = S.debitFor(SS.app.L, o); }
      replan(); SS.app.render();
    }
  });
  document.addEventListener('dragover', e => { if (state.view === 'import' && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', e => { if (state.view === 'import' && e.dataTransfer.files.length) { e.preventDefault(); take([...e.dataTransfer.files]); } });

  actions['imp-remove'] = a => {
    const i = +a.dataset.id;
    I.docs.splice(i, 1);
    I.entries = I.entries.filter(e => e.doc !== i);
    replan(); SS.app.render();
  };
  actions['imp-add'] = async a => {
    const c = counts();
    const off = I.docs.filter((d, i) => d.off !== 0 && I.entries.some(e => e.doc === i && e.as !== 'skip'));
    if (c.need) {
      if (!I.only) { I.only = true; SS.app.render(); }
      const first = $('.imp.need select'); if (first) first.focus();
      return toast(`${c.need} still ${c.need === 1 ? 'needs' : 'need'} a category. You can also pick “Don’t add”.`);
    }
    if (off.length && !(await confirmBox({ title: 'Add these anyway?', body: `${off.map(S.accountName).join(' and ')} couldn’t be checked against its closing balance. Compare the list with the statement first.`, ok: 'Add anyway' }))) return;
    a.disabled = true;
    try { I.done = await S.apply(SS.app.L, I.docs, I.entries, { before: I.before }); I.docs = []; I.entries = []; I.errors = []; I.only = false; }
    finally { a.disabled = false; }
    SS.app.render(); window.scrollTo(0, 0);
  };
  actions['imp-undo'] = async () => { await I.done.undo(); I.done = null; SS.app.render(); toast('The import was undone.'); };
  actions['imp-more'] = () => { I.done = null; SS.app.render(); };
})(globalThis);
