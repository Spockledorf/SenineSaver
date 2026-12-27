(function (root) {
  'use strict';
  const SS = root.SS, { money, model, cards } = SS, { $, esc, icon, views, actions, openForm, confirmBox, chips, toast } = SS.ui;

  function methodForm(id, kind) {
    const L = SS.app.L, m = id ? L.store.get(id) : null, used = m && L.methodInUse(id);
    return openForm({
      title: m ? 'Edit payment method' : 'Add payment method', ok: m ? 'Save' : 'Add',
      body: `<fieldset><legend>Kind</legend>${chips('kind', Object.entries(model.METHOD_LABEL).filter(([k]) => (used ? k === m.kind : !kind || k === kind)), m ? m.kind : kind || '')}</fieldset>
        <label class="field">Name<input type="text" name="name" maxlength="100" value="${esc(m ? m.name : '')}"></label>
        <div id="delay"><label class="field">Days until a purchase is ready to pay<input type="text" name="reminderDelayDays" inputmode="numeric" value="${m && m.kind === 'credit' ? cards.delayOf(m) : 2}"></label><p class="hint">Charges usually take a day or two to post. After this many days you’ll be reminded to pay them off.</p></div>`,
      extra: m ? `<button type="button" class="btn danger left" data-extra="rm">${used ? (m.archived ? 'Use again' : 'Archive') : 'Delete'}</button>` : '',
      onOpen(form) { const show = () => { $('#delay', form).hidden = form.kind.value !== 'credit'; }; form.addEventListener('change', show); show(); },
      onSubmit: async v => {
        SS.need(v.kind, 'Pick what kind it is.', 'kind');
        const first = v.kind === 'credit' && !L.methods({ archived: true }).some(x => x.kind === 'credit');
        const newId = await L.saveMethod({ id, name: v.name, kind: v.kind, reminderDelayDays: v.kind === 'credit' ? (/^\d+$/.test(v.reminderDelayDays.trim()) ? +v.reminderDelayDays : NaN) : null });
        if (first) SS.native.askToNotify();
        return newId;
      },
      onExtra: async () => {
        if (used) { await L.archiveMethod(id, !m.archived); toast(m.archived ? `${m.name} is back in use.` : `${m.name} is archived. Its transactions stay.`); return; }
        if (!(await confirmBox({ title: `Delete ${m.name}?`, ok: 'Delete', danger: true }))) return false;
        await L.deleteMethod(id);
      },
    });
  }

  views.methods = {
    title: 'Payment methods', short: 'Payment', icon: 'methods',
    render(L) {
      const all = L.methods({ archived: true }), live = all.filter(m => !m.archived), old = all.filter(m => m.archived);
      const row = m => {
        let info = model.METHOD_LABEL[m.kind], pay = '';
        if (m.kind === 'credit') {
          const s = L.card(m.id), n = cards.delayOf(m);
          info += `, ready to pay after ${n} ${n === 1 ? 'day' : 'days'}`;
          pay = `<div class="grow"><dl class="kv"><dt>Waiting to post</dt><dd>${money.fmt(s.waitingCents)}</dd><dt>Ready to pay</dt><dd>${money.fmt(s.readyCents)}</dd>${s.creditCents ? `<dt>Credit on the card</dt><dd>${money.fmt(s.creditCents)}</dd>` : `<dt>Owed in all</dt><dd>${money.fmt(s.owedCents)}</dd>`}</dl></div>${s.owedCents ? `<button type="button" class="btn small" data-act="payoff" data-card="${m.id}">Record payoff</button>` : ''}`;
        }
        return `<li><div class="grow"><h3>${esc(m.name)}</h3><span class="muted">${info}</span></div>${pay}<button type="button" class="btn small" data-act="method" data-id="${m.id}">Edit<span class="sr"> ${esc(m.name)}</span></button></li>`;
      };
      return `<div class="head"><h1>Payment methods</h1><span class="grow"></span><button type="button" class="btn primary" data-act="method">${icon('plus')}Add</button></div>
        ${live.length ? `<ul class="rows">${live.map(row).join('')}</ul>` : '<p class="empty">Add the ways you pay: direct ACH, debit cards, credit cards and cash.</p>'}
        ${old.length ? `<section class="sect"><h2>Archived</h2><ul class="rows">${old.map(row).join('')}</ul></section>` : ''}`;
    },
  };
  actions.method = a => methodForm(a.dataset.id);
  SS.ui.methodForm = methodForm;
})(globalThis);
