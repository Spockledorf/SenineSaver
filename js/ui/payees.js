/* Everyone the person has paid: which category each goes in, and what charges them again and again. */
(function (root) {
  'use strict';
  const SS = root.SS, { money, dates } = SS, { $, esc, icon, views, actions, openForm, categoryOptions, NEW, toast, friendly } = SS.ui;
  let q = '';

  const names = (L, p) => [...p.cats].sort((a, b) => b[1] - a[1]).map(([id]) => { const c = L.store.get(id); return L.categoryName(id) + (c && c.archived ? ' (archived)' : ''); });
  function rows(L) {
    const all = L.payees(), hit = all.filter(p => p.payee.toLowerCase().includes(q.toLowerCase().trim()));
    if (!hit.length) return `<p class="empty">${all.length ? 'No payees match.' : 'Payees show here after your first purchase.'}</p>`;
    return hit.map(p => `<button type="button" class="tx payee" data-act="payee" data-id="${esc(p.key)}"><span class="who">${esc(p.payee)}</span><span class="sub">${p.rule ? `Always ${esc(L.categoryName(p.rule))}` : esc(names(L, p).join(', ') || 'Split purchases')}</span><span class="st"><span class="muted">${p.count} ${p.count === 1 ? 'purchase' : 'purchases'}</span></span><span class="amt">${money.fmt(p.cents)}</span></button>`).join('');
  }
  const links = here => `<div class="btnrow" style="margin-bottom:14px">${[['transactions', 'Transactions'], ['payees', 'Payees'], ['repeating', 'Repeating charges']].filter(([k]) => k !== here).map(([k, l]) => `<a class="btn small" style="text-decoration:none;color:inherit" href="#${k}">${l}</a>`).join('')}</div>`;

  function payeeForm(key) {
    const L = SS.app.L, p = L.payees().find(x => x.key === key);
    if (!p) { toast('That payee has no purchases anymore.'); return Promise.resolve(); }
    const live = id => { const c = id && L.store.get(id); return c && !c.archived ? id : ''; };
    let picked = live(p.rule) || live(L.suggestCategory(p.payee)) || '', done = null;
    return openForm({
      title: p.payee, ok: 'Save',
      body: `<p class="muted">${p.count} ${p.count === 1 ? 'purchase' : 'purchases'}, ${money.fmt(p.cents)}${p.cats.size ? `. Now in ${esc(names(L, p).join(', '))}` : ''}.</p>
        <label class="field">Category<select name="categoryId">${categoryOptions(L, picked, { add: true })}</select></label>
        <label class="check"><input type="checkbox" name="always"${p.rule ? ' checked' : ''}><span>Always use this category for ${esc(p.payee)}</span></label>
        <label class="check"><input type="checkbox" name="move"><span id="move-text"></span></label>
        <p class="hint" id="move-hint"></p>`,
      onOpen(form) {
        const sel = form.elements.categoryId;
        const show = () => {
          const n = L.movable(key, sel.value).length;
          form.elements.move.disabled = !n; if (!n) form.elements.move.checked = false;
          $('#move-text', form).textContent = !sel.value ? 'Move past purchases here too' : n ? `Move ${n} past ${n === 1 ? 'purchase' : 'purchases'} here too` : 'Its past purchases are already here';
          $('#move-hint', form).textContent = `${n ? 'Moving them changes those months’ budgets too.' : ''}${p.splits ? ` ${p.splits} split ${p.splits === 1 ? 'purchase stays as it is' : 'purchases stay as they are'}.` : ''}`.trim();
        };
        sel.addEventListener('change', async () => {
          if (sel.value === NEW) {
            const id = await SS.ui.categoryForm();
            picked = id || picked;
            sel.innerHTML = categoryOptions(L, picked, { add: true });
          } else picked = sel.value;
          show();
        });
        show();
      },
      onSubmit: async (v, form) => {
        const always = form.elements.always.checked, move = form.elements.move.checked;
        SS.need(always || move || p.rule, 'Check at least one of the boxes.', 'always');
        SS.need(v.categoryId || (!always && !move), 'Pick a category.', 'categoryId');
        done = await L.setPayee(p.payee, { categoryId: v.categoryId, always, move });
      },
    }).then(ok => {
      if (!ok || !done) return;
      toast(done.moved ? `Moved ${done.moved} ${done.moved === 1 ? 'purchase' : 'purchases'}.` : 'Saved.', { action: 'Undo', onAction: () => done.undo().then(() => toast('Undone.'), e => toast(friendly(e))) });
    });
  }

  views.payees = {
    title: 'Payees', icon: 'payees', more: true,
    render: L => `<div class="head"><h1>Payees</h1></div>${links('payees')}
      <p class="hint">Pick one to always use the same category for it, or to move its past purchases.</p>
      <div class="filters" style="margin-top:12px"><label class="wide">Search<input type="search" data-payee-q value="${esc(q)}"></label></div><div id="payeelist">${rows(L)}</div>`,
  };
  document.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.payeeQ !== undefined) { q = e.target.value; const el = $('#payeelist'); if (el) el.innerHTML = rows(SS.app.L); } });

  views.repeating = {
    title: 'Repeating charges', icon: 'repeating', more: true,
    render(L) {
      const r = SS.repeating(L);
      const row = x => `<button type="button" class="tx payee" data-act="payee" data-id="${esc(x.payee.toLowerCase())}"><span class="who">${esc(x.payee)}</span><span class="sub">${esc([x.categoryId ? L.categoryName(x.categoryId) : 'Split', x.next ? `next around ${dates.dayShort(x.next)}` : `last on ${dates.dayLabel(x.last)}`].join(' · '))}</span><span class="st"><span class="muted">${x.every.label}</span></span><span class="amt">${x.varies ? 'About ' : ''}${money.fmt(x.cents)}</span></button>`;
      return `<div class="head"><h1>Repeating charges</h1></div>${links('repeating')}
        ${r.active.length ? `<div class="figs"><div class="fig"><b>${money.fmt(r.monthCents)}</b><span>A month in all</span></div><div class="fig"><b>${money.fmt(r.monthCents * 12)}</b><span>A year</span></div></div>
          <section class="sect"><h2>Going now</h2>${r.active.map(row).join('')}</section>` : '<p class="empty">Nothing found yet. This fills in once there are two or three months of purchases. Charges that come once a year need two years.</p>'}
        ${r.quiet.length ? `<section class="sect"><h2>Not seen lately</h2><p class="hint">These may have stopped, or newer statements aren’t imported yet. They aren’t in the totals.</p>${r.quiet.map(row).join('')}</section>` : ''}
        <p class="hint" style="margin-top:18px">Worked out from the purchases in this app, so check it against your accounts. A bill that comes at odd times won’t show.</p>`;
    },
  };
  actions.payee = a => payeeForm(a.dataset.id);
  SS.ui.payeeLinks = links;
})(globalThis);
