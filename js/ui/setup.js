/* The first run: categories, the money on hand, then payment methods. */
(function (root) {
  'use strict';
  const SS = root.SS, { model } = SS, { $, $$, esc, icon, chips, moneyInput, readMoney, actions } = SS.ui;
  const gate = html => { const g = $('#gate-body'); g.innerHTML = html; $('#gate').hidden = false; $('#app').hidden = true; window.scrollTo(0, 0); const h = $('h1', g); h.tabIndex = -1; h.focus(); };
  const oops = e => { $('.error', $('#gate-body')).textContent = SS.ui.friendly(e); };
  const form = (html, next) => { gate(`<form novalidate autocomplete="off">${html}</form>`); $('form', $('#gate-body')).addEventListener('submit', async e => { e.preventDefault(); const b = $('[type=submit]', e.target); b.disabled = true; try { await next(e.target); } catch (err) { oops(err); } finally { b.disabled = false; } }); };

  function welcome() {
    gate(`<div class="mark">${icon('coins')}</div><h1>Senine Saver</h1><p>Give every dollar a job, and see where it goes.</p>
      <div class="btnrow"><button type="button" class="btn primary" data-act="setup-new">Set up a new budget</button><button type="button" class="btn" data-act="setup-connect">Connect to my other device</button></div>
      <button type="button" class="textbtn" data-act="setup-restore">Restore from a backup</button>`);
  }
  function categories() {
    form(`<h1>Your categories</h1><p>Uncheck what you don’t need. You can rename, add and move them later${SS.native.on ? ' in a web browser' : ''}.</p>
      ${model.STARTER.map(([g, names], i) => `<fieldset class="block"><legend>${esc(g)}</legend>${names.map(n => `<label class="check"><input type="checkbox" name="g${i}" value="${esc(n)}" checked><span>${esc(n)}</span></label>`).join('')}
        <label class="field">Add your own to ${esc(g)} (separate with commas)<input type="text" name="more${i}"></label></fieldset>`).join('')}
      <p class="hint" style="margin-top:16px">Tithing is already there. ${SS.app.L.settings().tithingRatePercent}% of each paycheck is set aside for it, and you can change that in Settings.</p>
      <p class="error" role="alert"></p><div class="btnrow"><button type="submit" class="btn primary">Next</button></div>`,
    async f => {
      const groups = model.STARTER.map(([g], i) => {
        const seen = new Set(), list = [...$$(`[name=g${i}]:checked`, f).map(x => x.value), ...f.elements['more' + i].value.split(',')].map(x => SS.clean(x, 100)).filter(x => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
        return [g, list];
      }).filter(([, l]) => l.length);
      await SS.app.L.addStarter(groups);
      money();
    });
  }
  function money() {
    form(`<h1>Money you have right now</h1><p>Add up your checking account, savings and cash. This becomes the first money you give a job.</p>
      <label class="field amount">Amount${moneyInput('amount', null)}</label><p class="hint">Don’t subtract what you owe on credit cards. Skip this by leaving it blank.</p>
      <p class="error" role="alert"></p><div class="btnrow"><button type="submit" class="btn primary">Next</button></div>`,
    async f => {
      const c = readMoney(f.amount.value, 'amount', 0), { L } = SS.app;
      SS.need(c >= 0, 'Enter $0 or more.', 'amount');
      /* A reload in the middle of setting up mustn't add it twice. */
      const old = L.store.all('Transaction').find(t => t.type === 'income' && t.payee === 'Starting money');
      if (c) await L.saveTransaction({ id: old && old.id, type: 'income', date: SS.dates.today(), payee: 'Starting money', amountCents: c, isPaycheck: false });
      methods();
    });
  }
  function methods() {
    const { L } = SS.app, list = L.methods();
    gate(`<h1>How do you pay?</h1><p>Add each account, card or cash you use. Credit cards get a reminder to pay them off ${SS.native.on ? '' : 'in the Android app '}about 2 days after each purchase.</p>
      ${list.length ? `<ul class="rows">${list.map(m => `<li><span class="grow">${esc(m.name)}</span><span class="muted">${model.METHOD_LABEL[m.kind]}</span></li>`).join('')}</ul>` : ''}
      <div class="btnrow">${Object.entries(model.METHOD_LABEL).map(([k, l]) => `<button type="button" class="btn" data-act="setup-method" data-kind="${k}">${icon('plus')}${l}</button>`).join('')}</div>
      <div class="btnrow"><button type="button" class="btn primary" data-act="setup-done"${list.length ? '' : ' disabled style="cursor:default"'}>Start budgeting</button></div>`);
  }
  const step = f => async () => { if (await f()) { if (SS.app.isSetUp()) SS.app.show(); else welcome(); } };
  actions['setup-new'] = categories;
  actions['setup-connect'] = step(() => SS.ui.connect());
  actions['setup-restore'] = step(() => SS.ui.restore());
  actions['setup-method'] = async a => {
    const { L } = SS.app;
    if (a.dataset.kind === 'cash' && !L.methods().some(m => m.kind === 'cash')) await L.saveMethod({ name: 'Cash', kind: 'cash' });
    else await SS.ui.methodForm(null, a.dataset.kind);
    methods();
  };
  actions['setup-done'] = async () => { await SS.app.L.saveSettings({ setupDone: true }); location.hash = SS.native.on ? '#dashboard' : '#budget'; SS.app.show(); };
  SS.ui.welcome = welcome;
})(globalThis);
