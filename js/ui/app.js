(function (root) {
  'use strict';
  const SS = root.SS, { $, $$, esc, icon, views, state, actions } = SS.ui;
  const app = SS.app = { isSetUp: () => !!app.L.settings().setupDone };

  /* ---------------- drawing ---------------- */
  /* Redraws the screen without losing the box being typed in or the place on the page. */
  function keyOf(el) {
    if (!el || !$('#main').contains(el)) return null;
    const d = el.dataset;
    for (const k of ['assign', 'filter', 'setting', 'lock', 'look', 'imp', 'impAccount', 'impDebitCard', 'impDebit', 'impFast', 'impSet']) if (d[k] !== undefined) return `[data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(d[k])}"]`;
    return d.act ? `[data-act="${d.act}"]` + ['id', 'step', 'cat', 'card', 'group'].filter(k => d[k]).map(k => `[data-${k}="${CSS.escape(d[k])}"]`).join('') : null;
  }
  app.render = () => {
    if (!app.isSetUp() || $('#app').hidden) return;
    const el = document.activeElement, key = keyOf(el), typed = el && 'value' in el && el.defaultValue !== undefined && el.value !== el.defaultValue ? { v: el.value, a: el.selectionStart, b: el.selectionEnd } : null, y = window.scrollY;
    state.drawing = true;
    try {
      $('#main').innerHTML = SS.ui.syncBanner() + views[state.view].render(app.L);
      const back = key && $(key);
      if (back) { back.focus({ preventScroll: true }); if (typed && back.value !== typed.v) { back.value = typed.v; if (typed.a != null && back.setSelectionRange) try { back.setSelectionRange(typed.a, typed.b); } catch (e) { /* not a text box */ } } }
      window.scrollTo(0, y);
    } finally { state.drawing = false; }
    foot();
  };
  const foot = () => { $('#sync-foot').textContent = app.sync.on ? SS.ui.syncText(app.sync) : ''; };

  function nav() {
    const list = Object.entries(views);
    const order = ['dashboard', 'budget', 'transactions', 'payees', 'repeating', 'import', 'methods', 'goals', 'categories', 'settings'];
    $('#nav').innerHTML = list.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([k, v]) => `<a href="#${k}"${v.more ? ' class="more"' : ''}${k === state.view ? ' aria-current="page"' : ''}>${icon(v.icon)}<span>${esc(matchMedia('(max-width:860px)').matches && v.short ? v.short : v.title)}</span></a>`).join('');
  }
  function route() {
    const want = location.hash.slice(1), v = Object.hasOwn(views, want) ? want : 'dashboard';
    const moved = v !== state.view;
    state.view = v;
    document.title = `${views[v].title} · Senine Saver`;
    $('#fab').hidden = v === 'import';           // it has its own button there
    nav(); app.render();
    if (moved) { window.scrollTo(0, 0); $('#main').focus({ preventScroll: true }); }
  }
  app.show = () => {
    $('#gate').hidden = true; $('#app').hidden = false;
    $('#fab').innerHTML = SS.ui.addButtons().replace('Snap a receipt', 'Snap').replace('Add transaction', 'Add');
    route();
    SS.native.resume();
  };
  actions.month = a => { state.month = SS.dates.addMonths(state.month, +a.dataset.step); app.render(); };

  /* ---------------- starting ---------------- */
  async function boot() {
    $('#brand').innerHTML = icon('coins') + 'Senine Saver';
    let db;
    try { db = await SS.IndexedDB.open(); await db.get('deviceId'); }
    catch (e) {
      console.error(e);
      $('#gate-body').innerHTML = '<h1>Can’t save data here</h1><p>This browser isn’t letting Senine Saver store anything. Private windows and some privacy settings do that. Open it in a normal window and try again.</p>';
      $('#gate').hidden = false; return;
    }
    app.store = await new SS.Store(db).open();
    app.L = new SS.Ledger(app.store);
    await app.L.ensureBuiltins();
    if (app.isSetUp()) await app.L.addLaterStarters();
    state.month = SS.dates.monthOf(SS.dates.today());
    app.sync = new SS.Sync({ store: app.store, secrets: SS.native.on ? new SS.PhoneSecrets(SS.native.plugins.Secrets) : new SS.BrowserSecrets(db), onState: () => { if (SS.app.sync) onSync(); } });

    /* Two tabs open at once stay the same. */
    const tabs = root.BroadcastChannel ? new BroadcastChannel('seninesaver') : null;
    if (tabs) tabs.onmessage = e => app.store.absorb(e.data);
    app.store.on(info => {
      if (tabs && !info.tab) tabs.postMessage(info.records);
      app.render(); SS.native.replan();
    });
    await SS.native.start();
    if (app.isSetUp()) app.show(); else SS.ui.welcome();
    /* Ask the browser not to clear this data when the disk runs low. */
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && location.protocol === 'https:' && !SS.native.on) navigator.serviceWorker.register('sw.js').catch(e => console.error(e));
    app.sync.start();
  }
  let shown = '';
  function onSync() {
    const S = app.sync;
    foot();
    const line = $('#sync-status'); if (line) line.textContent = SS.ui.syncText(S);
    /* The buttons and banner depend on the state; "syncing" comes and goes too fast to redraw for. */
    if (S.state !== 'syncing' && S.state !== shown) { shown = S.state; app.render(); }
  }

  window.addEventListener('hashchange', () => { if (app.L && app.isSetUp()) route(); });
  matchMedia('(max-width:860px)').addEventListener('change', () => app.L && nav());
  let day = SS.dates.today();
  const newDay = () => {
    const t = SS.dates.today();
    if (t === day) return;
    if (state.month === SS.dates.monthOf(day)) state.month = SS.dates.monthOf(t);
    day = t; app.render(); SS.native.replan();       // Waiting to post may have become Ready to pay
  };
  setInterval(() => app.L && newDay(), 30000);
  document.addEventListener('visibilitychange', () => { if (document.hidden || !app.L) return; newDay(); SS.native.resume(); if (app.sync.on) app.sync.schedule(300); });
  window.addEventListener('online', () => app.sync && app.sync.on && app.sync.schedule(500));
  /* Someone may be using the app on another device right now. */
  setInterval(() => { if (!document.hidden && navigator.onLine !== false && app.sync) app.sync.check(); }, 30000);
  boot();
})(globalThis);
