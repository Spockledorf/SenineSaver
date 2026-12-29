/* What every screen shares: escaping, icons, dialogs, messages and the click handler. */
(function (root) {
  'use strict';
  const SS = root.SS;
  const { money, dates } = SS;
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const PATHS = {
    coins: 'M3.5 6.5a8.5 3.4 0 1 1 17 0a8.5 3.4 0 1 1-17 0zM3.5 6.5v5.5a8.5 3.4 0 0 0 17 0V6.5M3.5 12v5.5a8.5 3.4 0 0 0 17 0V12',
    dashboard: 'M4 20V11M10 20V4M16 20v-7M21 20H3', budget: 'M4 5h16v14H4zM4 10h16M10 10v9', transactions: 'M4 7h13M14 4l3 3-3 3M20 17H7M10 14l-3 3 3 3',
    methods: 'M3 6h18v12H3zM3 10.5h18M7 15h3', goals: 'M6 21V4M6 5h11l-2.5 3.5L17 12H6', categories: 'M4 6h16M4 12h16M4 18h10',
    settings: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4', plus: 'M12 5v14M5 12h14', import: 'M12 4v10.5M7.5 10.5l4.5 4.5 4.5-4.5M4 16v4h16v-4', camera: 'M4 8h4l1.5-2.5h5L16 8h4v11H4zM8.8 13.2a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0',
    left: 'M14.5 6l-6 6 6 6', right: 'M9.5 6l6 6-6 6', up: 'M6 14.5l6-6 6 6', down: 'M6 9.5l6 6 6-6', x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5',
    payees: 'M4 20v-1.5a4.5 4.5 0 0 1 9 0V20M5.5 9a3 3 0 1 0 6 0a3 3 0 1 0-6 0M16 8h5M16 12h5M16 16h5', repeating: 'M5 11a7 7 0 0 1 12.5-3.5L20 10M20 5v5h-5M19 13a7 7 0 0 1-12.5 3.5L4 14M4 19v-5h5',
    clock: 'M12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16zM12 8v4.5l3 1.8', due: 'M12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16zM12 8v5M12 16v.2',
  };
  const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;

  /* ---------------- messages ---------------- */
  let toastTimer;
  function toast(msg, { action, onAction } = {}) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
    if (action) $('button', el).onclick = () => { el.hidePopover(); onAction(); };
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();                     // a popover shows above open dialogs
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.matches(':popover-open') && el.hidePopover(), action ? 7000 : 4000);
  }
  const friendly = e => {
    if (e instanceof SS.RuleError || e instanceof SS.BadData || e instanceof SS.SyncError || e instanceof SS.WrongPassphrase) return e.message;
    console.error(e);
    return 'That didn’t work, so nothing was changed. Try again.';
  };

  /* ---------------- dialogs ---------------- */
  /* Opens a form in a dialog. onSubmit gets the form's values; throwing a RuleError shows its message
     and points at its field, and anything else it returns closes the dialog. Resolves to what
     onSubmit returned, or undefined when cancelled. */
  function openForm({ title, body, ok = 'Save', cancel = 'Cancel', danger = false, extra = '', wide = false, onOpen, onSubmit = () => true, onExtra }) {
    return new Promise(resolve => {
      const d = document.createElement('dialog');
      if (wide) d.className = 'wide';
      d.setAttribute('aria-labelledby', 'dlg-title');
      d.innerHTML = `<form novalidate autocomplete="off"><h2 id="dlg-title">${esc(title)}</h2>${body}<p class="error" role="alert"></p>
        <div class="actions">${extra}${cancel ? `<button type="button" class="btn" data-cancel>${esc(cancel)}</button>` : ''}<button type="submit" class="btn ${danger ? 'danger-solid' : 'primary'}">${esc(ok)}</button></div></form>`;
      const form = $('form', d), err = $('.actions', d).previousElementSibling, btn = $('[type=submit]', d);
      let result, busy = false;
      const fail = e => {
        err.textContent = friendly(e);
        $$('.bad', form).forEach(x => { x.classList.remove('bad'); x.removeAttribute('aria-invalid'); });
        const f = e.field && $(`[name="${e.field}"]`, form);
        if (f) { f.classList.add('bad'); f.setAttribute('aria-invalid', 'true'); f.focus(); }
        err.scrollIntoView({ block: 'nearest' });
      };
      const run = async fn => {
        if (busy) return;
        busy = true; btn.disabled = true; err.textContent = '';
        try { const r = await fn(); if (r !== false) { result = r === undefined ? true : r; d.close(); } }
        catch (e) { fail(e); }
        finally { busy = false; btn.disabled = false; }
      };
      form.addEventListener('submit', e => { e.preventDefault(); run(() => onSubmit(Object.fromEntries(new FormData(form)), form)); });
      d.addEventListener('click', e => {
        if (e.target.closest('[data-cancel]')) d.close();
        const x = e.target.closest('[data-extra]');
        if (x && onExtra) run(() => onExtra(x.dataset.extra, form));
      });
      d.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
      d.addEventListener('close', () => { d.remove(); resolve(result); });
      document.body.append(d);
      d.showModal();
      if (onOpen) onOpen(form, d);
    });
  }
  const confirmBox = ({ title, body = '', ok = 'OK', cancel = 'Cancel', danger }) => openForm({ title, body: `<p>${esc(body)}</p>`, ok, cancel, danger });

  /* ---------------- bits of screens ---------------- */
  const opt = (value, label, on) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
  const NEW = 'new', addOption = () => opt(NEW, 'Add category…');
  function categoryOptions(L, selected, { blank = 'Pick a category', except, add } = {}) {
    const tree = L.tree();
    const chosen = selected && L.store.raw(selected);
    const hidden = chosen && !L.categories().some(c => c.id === selected);     // archived since it was used
    return (blank ? opt('', blank, !selected) : '') + (hidden ? opt(selected, L.categoryName(selected), true) : '')
      + tree.filter(g => g.cats.length).map(g => `<optgroup label="${esc(g.group.name)}">${g.cats.filter(c => c.id !== except).map(c => opt(c.id, c.name, c.id === selected)).join('')}</optgroup>`).join('') + (add ? addOption() : '');
  }
  const chips = (name, list, value) => `<div class="chips">${list.map(([v, l]) => `<label class="chip"><input type="radio" name="${name}" value="${esc(v)}"${v === value ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
  const moneyInput = (name, cents, attrs = '') => `<input type="text" name="${name}" inputmode="decimal" value="${cents == null ? '' : money.plain(cents)}" ${attrs}>`;
  /* Reads an amount box. Blank gives `blank`; anything unreadable is a RuleError on that field. */
  function readMoney(text, field, blank) {
    if (!String(text ?? '').trim() && blank !== undefined) return blank;
    const c = money.parse(text);
    if (c === null) throw new SS.RuleError('Enter an amount like 12.34.', field);
    return c;
  }
  const monthNav = month => `<div class="monthnav"><button type="button" class="iconbtn" data-act="month" data-step="-1" aria-label="Previous month">${icon('left')}</button><h1>${esc(dates.monthLabel(month))}</h1><button type="button" class="iconbtn" data-act="month" data-step="1" aria-label="Next month">${icon('right')}</button></div>`;
  const amt = (c, cls = '') => `<span class="${c < 0 ? 'neg ' : ''}${cls}">${money.fmt(c)}</span>`;
  const meter = (part, whole) => {
    const over = part > whole, pct = whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : part > 0 ? 100 : 0;
    return `<div class="meter${over ? ' over' : ''}${pct <= 0 ? ' none' : ''}"><i style="width:${pct.toFixed(1)}%"></i></div>`;
  };

  /* ---------------- clicks ---------------- */
  const actions = {}, views = {};
  document.addEventListener('click', async e => {
    const a = e.target.closest('[data-act]');
    if (!a || !actions[a.dataset.act]) return;
    try { await actions[a.dataset.act](a, e); } catch (err) { toast(friendly(err)); }
  });

  SS.ui = { $, $$, esc, icon, toast, friendly, openForm, confirmBox, opt, categoryOptions, NEW, addOption, chips, moneyInput, readMoney, monthNav, amt, meter, actions, views, state: { view: 'dashboard', month: null } };
})(globalThis);
