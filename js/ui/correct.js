/* Correcting an import by hand: shows the statement's own pages, and changes, adds or removes what
   was read from them. The PDF stays in memory only while its statement is in the import list. */
(function (root) {
  'use strict';
  const SS = root.SS, { money, dates, statements: S } = SS, { $, $$, esc, actions, state, openForm, chips, moneyInput, readMoney, toast } = SS.ui;
  const I = state.import;
  let refresh = () => {};          // redraws the open PDF view, if there is one

  /* ---------------- drawing pages ---------------- */
  async function open(d) {
    const lib = await SS.ui.importing.reader();
    const task = lib.getDocument({ data: new Uint8Array(d.pdf.slice(0)), verbosity: 0, isEvalSupported: false, useWasm: false, disableFontFace: true, useSystemFonts: true });
    try { return { task, pdf: await task.promise }; } catch (e) { task.destroy().catch(() => {}); throw e; }
  }
  /* Draws a page, or only the strip around the height `y` on it, into a canvas. */
  async function draw(page, canvas, width, y) {
    const base = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: width / base.width });
    const mid = y === undefined ? 0 : view.convertToViewportPoint(0, y)[1], half = view.scale * 46;
    canvas.width = Math.round(view.width); canvas.height = Math.round(y === undefined ? view.height : half * 2);
    const c = canvas.getContext('2d'), top = y === undefined ? 0 : mid - half - view.scale * 4;
    await page.render({ canvas, canvasContext: c, viewport: view, transform: [1, 0, 0, 1, 0, -top] }).promise;
    if (y !== undefined) { c.fillStyle = 'rgba(255,196,0,.28)'; c.fillRect(0, half - view.scale * 6, canvas.width, view.scale * 15); }
  }

  /* ---------------- one transaction ---------------- */
  function update(i, entry, flipped) {
    if (entry && flipped) I.entries = I.entries.filter(e => e !== entry);      // what it was no longer fits
    SS.ui.importing.replan(); SS.app.render(); refresh();
    const d = I.docs[i];
    return d.off === 0 ? 'It all adds up now.' : d.off === null ? 'Saved.' : `Saved. Still off by ${money.fmt(Math.abs(d.off))}.`;
  }
  /* row: its place in the statement's list, or null to add one that was missed. */
  async function correct(i, row) {
    const d = I.docs[i], r = row === null ? null : d.rows[row], entry = r && I.entries.find(e => e.doc === i && e.row === row);
    const spot = r && r.line !== undefined && d.at[r.line], out = r ? r.out : true;
    let shown, said;
    await openForm({
      title: r ? 'Correct this transaction' : 'Add a missing one',
      extra: r ? '<button type="button" class="btn left" data-extra="remove">Remove</button>' : '',
      body: `${spot ? '<div class="strip" tabindex="0" role="group" aria-label="This line on the statement"><canvas role="img" aria-label="Picture of this line on the statement"></canvas></div>' : ''}
        <label class="field">Date<input type="date" name="date" value="${esc(r ? r.date : d.end)}"></label>
        <label class="field">Payee<input type="text" name="payee" maxlength="200" value="${esc(entry ? entry.payee : r ? r.payee || S.nameOf(r.text, d.kind) : '')}"></label>
        <label class="field">Amount${moneyInput('amount', r ? r.cents : null)}</label>
        <fieldset class="field"><legend>Kind</legend>${chips('out', d.kind === 'card' ? [['1', 'Purchase or fee'], ['0', 'Payment or refund']] : [['1', 'Money out'], ['0', 'Money in']], out ? '1' : '0')}</fieldset>`,
      onOpen(form) {
        if (!spot) return;
        (async () => {
          shown = await open(d);
          const box = $('.strip', form), c = $('canvas', box);
          await draw(await shown.pdf.getPage(spot.page + 1), c, 1500, spot.y);
        })().catch(e => { console.error(e); const box = $('.strip', form); if (box) box.remove(); });
      },
      onExtra() {
        S.removeRow(d, row); update(i);
        said = () => toast(`Removed. ${d.off === 0 ? 'It all adds up now.' : ''}`.trim(), { action: 'Undo', onAction: () => { if (!I.docs.includes(d)) return; r.gone = false; S.recheck(d); update(I.docs.indexOf(d)); } });
      },
      onSubmit(v) {
        const cents = readMoney(v.amount, 'amount');
        S.fixRow(d, row, { date: v.date, payee: v.payee, cents, out: v.out === '1' });
        const text = update(i, entry, out !== (v.out === '1'));
        said = () => toast(text);
      },
    });
    if (shown) shown.task.destroy().catch(() => {});
    if (said) said();
    return !!said;
  }
  actions['imp-fix'] = a => { const e = I.entries[+a.dataset.id]; return e.row === undefined ? balances(e.doc) : correct(e.doc, e.row); };

  /* ---------------- the balances ---------------- */
  /* A card can be overpaid and an account overdrawn, so these may be below zero. */
  const signed = (text, field) => { const t = String(text || '').trim(), neg = /^[-−]/.test(t); const c = readMoney(t.replace(/^[-−]\s*/, ''), field); return neg ? -c : c; };
  async function balances(i) {
    const d = I.docs[i]; let text;
    const box = (name, label, cents) => `<label class="field">${label}<input type="text" name="${name}" inputmode="text" value="${cents == null ? '' : (cents < 0 ? '-' : '') + money.plain(Math.abs(cents))}"></label>`;
    await openForm({
      title: 'Correct the balances',
      body: `<p>Copy these from the statement. The app uses them to check that nothing is missing.</p>${box('opening', d.kind === 'card' ? 'Previous balance' : 'Beginning balance', d.opening)}${box('closing', d.kind === 'card' ? 'New balance' : 'Ending balance', d.closing)}`,
      onSubmit(v) { S.fixBalances(d, signed(v.opening, 'opening'), signed(v.closing, 'closing')); text = update(i); },
    });
    if (text) toast(text);
  }

  /* ---------------- the whole statement ---------------- */
  async function viewPdf(i) {
    const d = I.docs[i], shown = await open(d), { pdf } = shown;
    let eye;
    const status = () => (d.off === 0 ? 'Everything adds up.' : d.off === null ? 'The balances weren’t found.' : `Off by ${money.fmt(Math.abs(d.off))}.`);
    try {
      await openForm({
        title: S.accountName(d), ok: 'Done', cancel: '', wide: true,
        extra: '<button type="button" class="btn left" data-pdf="zoom">Zoom in</button><button type="button" class="btn" data-pdf="balances">Balances</button><button type="button" class="btn" data-pdf="add">Add a missing one</button>',
        body: `<p><strong role="status" data-pdf-status>${esc(status())}</strong> Highlighted lines were read as transactions. Tap one to correct it.</p><div class="pages" tabindex="0" role="group" aria-label="Statement pages">${Array.from({ length: pdf.numPages }, (_, n) => `<div class="page" data-page="${n}"><canvas role="img" aria-label="Page ${n + 1}"></canvas></div>`).join('')}</div>`,
        onOpen(form) {
          const boxes = $$('.page', form), views = [];
          const mark = () => {
            $('[data-pdf-status]', form).textContent = status();
            for (const b of boxes) {
              $$('.readline', b).forEach(m => m.remove());
              const v = views[+b.dataset.page]; if (!v) continue;
              d.rows.forEach((r, n) => {
                const at = !r.gone && r.line !== undefined && d.at[r.line];
                if (!at || at.page !== +b.dataset.page) return;
                const m = document.createElement('button'), y = v.convertToViewportPoint(0, at.y)[1];
                m.type = 'button'; m.className = 'readline' + (r.was ? ' fixed' : ''); m.dataset.pdf = 'row'; m.dataset.row = n;
                m.style.top = `${((y - 10) / v.height) * 100}%`; m.style.height = `${(14 / v.height) * 100}%`;
                m.setAttribute('aria-label', `Correct ${r.payee || S.nameOf(r.text, d.kind)}, ${dates.dayShort(r.date)}, ${money.fmt(r.cents)}`);
                b.append(m);
              });
            }
          };
          /* Only pages near the screen are kept drawn, so a long statement doesn't fill the memory. */
          eye = new IntersectionObserver(list => {
            for (const x of list) {
              const c = $('canvas', x.target), n = +x.target.dataset.page;
              if (!x.isIntersecting) { if (c.dataset.on) { c.width = c.height = 0; delete c.dataset.on; } continue; }
              if (c.dataset.on) continue;
              c.dataset.on = '1';
              pdf.getPage(n + 1).then(p => draw(p, c, 1500)).catch(e => console.error(e));
            }
          }, { root: $('.pages', form), rootMargin: '400px' });
          (async () => {
            for (const b of boxes) {
              const v = (await pdf.getPage(+b.dataset.page + 1)).getViewport({ scale: 1 });
              views[+b.dataset.page] = v; b.style.aspectRatio = `${v.width} / ${v.height}`;
            }
            refresh = mark; mark(); boxes.forEach(b => eye.observe(b));
          })().catch(e => console.error(e));
          form.addEventListener('click', async e => {
            const b = e.target.closest('[data-pdf]'); if (!b) return;
            const what = b.dataset.pdf;
            if (what === 'zoom') {
              const p = $('.pages', form), big = p.classList.toggle('big'), k = big ? 2.2 : 1 / 2.2, top = p.scrollTop;
              b.textContent = big ? 'Zoom out' : 'Zoom in'; p.scrollTop = top * k; return;
            }
            try { await (what === 'row' ? correct(i, +b.dataset.row) : what === 'add' ? correct(i, null) : balances(i)); } catch (err) { toast(SS.ui.friendly(err)); }
          });
        },
      });
    } finally { refresh = () => {}; if (eye) eye.disconnect(); shown.task.destroy().catch(() => {}); }
  }
  actions['imp-view'] = a => viewPdf(+a.dataset.id);
  actions['imp-missing'] = a => correct(+a.dataset.id, null);
  actions['imp-balances'] = a => balances(+a.dataset.id);
})(globalThis);
