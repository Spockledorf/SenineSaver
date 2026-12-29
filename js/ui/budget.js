(function (root) {
  'use strict';
  const SS = root.SS, { money } = SS, { esc, icon, $, monthNav, amt, views, actions, state, openForm, categoryOptions, moneyInput, readMoney, toast } = SS.ui;

  function banner(m) {
    const from = m.overspentIn ? ` ${money.fmt(m.overspentIn)} of last month’s overspending was taken out.` : '';
    if (m.toAssign < 0) return `<div class="toassign neg" role="status"><b>${money.fmt(m.toAssign)}</b><p><strong>You’ve assigned more than you have.</strong> Take ${money.fmt(-m.toAssign)} back from a category.${from}</p></div>`;
    return `<div class="toassign"><b>${money.fmt(m.toAssign)}</b><p>${m.toAssign ? 'To assign. Give every dollar a category or a goal.' : 'Every dollar has a job.'}${from}</p></div>`;
  }

  views.budget = {
    title: 'Budget', icon: 'budget',
    render(L) {
      const m = L.budget.month(state.month);
      const active = new Set(L.categories().map(c => c.id));
      const line = (id, name) => {
        const x = m.cats.get(id) || { carried: 0, assigned: 0, spent: 0, available: 0 };
        return `<tr><th scope="row">${esc(name)}</th><td class="num opt">${money.fmt(x.carried)}</td>
          <td class="num"><input type="text" class="assign" inputmode="decimal" data-assign="${id}" aria-label="Assigned to ${esc(name)}" value="${money.plain(x.assigned)}"></td>
          <td class="num">${money.fmt(x.spent)}</td><td class="num avail">${amt(x.available)}${x.available < 0 ? `<br><button type="button" class="btn small" data-act="cover" data-cat="${id}">Cover</button>` : ''}</td></tr>`;
      };
      const rows = L.tree().filter(g => g.cats.length).map(({ group, cats }) => {
        const t = cats.reduce((a, c) => { const x = m.cats.get(c.id); if (x) { a.c += x.carried; a.a += x.assigned; a.s += x.spent; a.v += x.available; } return a; }, { c: 0, a: 0, s: 0, v: 0 });
        return `<tr class="grp"><th scope="rowgroup">${esc(group.name)}</th><td class="num opt">${money.fmt(t.c)}</td><td class="num">${money.fmt(t.a)}</td><td class="num">${money.fmt(t.s)}</td><td class="num">${amt(t.v)}</td></tr>${cats.map(c => line(c.id, c.name)).join('')}`;
      });
      const old = [...m.cats].filter(([id, x]) => !active.has(id) && (x.carried || x.assigned || x.spent));
      if (old.length) rows.push(`<tr class="grp"><th colspan="5" scope="rowgroup">Archived</th></tr>${old.map(([id]) => line(id, L.categoryName(id))).join('')}`);
      return `<div class="head">${monthNav(state.month)}<span class="grow"></span><div class="btnrow"><button type="button" class="btn" data-act="fill">Fill in</button><button type="button" class="btn" data-act="move">Move money</button><a class="btn" style="text-decoration:none;color:inherit" href="#goals">Goals</a><a class="btn" style="text-decoration:none;color:inherit" href="#categories">Edit categories</a></div></div>
        ${banner(m)}
        <table class="tbl"><thead><tr><th scope="col">Category</th><th scope="col" class="num opt">Carried in</th><th scope="col" class="num">Assigned</th><th scope="col" class="num">Spent</th><th scope="col" class="num">Available</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
    },
  };

  /* Saved on leaving the box. A redraw also takes the focus away; that isn't leaving. */
  document.addEventListener('focusout', async e => {
    const id = e.target.dataset && e.target.dataset.assign;
    if (!id || state.drawing) return;
    const L = SS.app.L, now = L.budget.month(state.month).cats.get(id);
    try { const c = readMoney(e.target.value, null, 0); if (c !== now.assigned) await L.assign(state.month, id, c); else e.target.value = money.plain(c); }
    catch (err) { toast(SS.ui.friendly(err)); e.target.value = money.plain(now.assigned); }
  });
  document.addEventListener('focusin', e => { if (e.target.dataset && e.target.dataset.assign) e.target.select(); });
  /* Enter goes down to the next category, as in a spreadsheet. */
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.dataset || !e.target.dataset.assign) return;
    e.preventDefault();
    const all = SS.ui.$$('[data-assign]'), next = all[all.indexOf(e.target) + 1];
    if (next) next.focus(); else e.target.blur();
  });

  function moveDialog({ from = '', to = '', cents = null, title = 'Move money' }) {
    const L = SS.app.L, m = L.budget.month(state.month), TA = 'toassign';
    const label = SS.ui.opt(TA, `To assign (${money.fmt(m.toAssign)})`, from === TA), labelTo = SS.ui.opt(TA, 'To assign', to === TA);
    return openForm({
      title, ok: 'Move',
      body: `<label class="field">Amount${moneyInput('amount', cents)}</label>
        <label class="field">From<select name="from">${SS.ui.opt('', 'Pick where it comes from', !from)}${label}${categoryOptions(L, from, { blank: '' })}</select></label><p class="hint" id="has"></p>
        <label class="field">To<select name="to">${SS.ui.opt('', 'Pick where it goes', !to)}${labelTo}${categoryOptions(L, to, { blank: '' })}</select></label>`,
      onOpen(form) {
        const show = () => { const c = m.cats.get(form.from.value); $('#has', form).textContent = c ? `${money.fmt(c.available)} available there.` : ''; };
        form.from.addEventListener('change', show); show();
        (cents === null ? form.amount : form.from).focus();
      },
      onSubmit: async v => {
        SS.need(v.from, 'Pick where the money comes from.', 'from'); SS.need(v.to, 'Pick where the money goes.', 'to');
        await L.moveMoney(state.month, v.from === TA ? null : v.from, v.to === TA ? null : v.to, readMoney(v.amount, 'amount'));
        toast('Money moved.');
      },
    });
  }
  /* All of a month's amounts in one list, started from last month or from what's usually spent. */
  actions.fill = async () => {
    const L = SS.app.L, month = state.month, rows = L.fillRows(month), m = L.budget.month(month), had = rows.reduce((s, r) => s + r.now, 0), start = rows.some(r => r.last) ? 'last' : 'usual';
    let done;
    await openForm({
      title: `Fill in ${SS.dates.monthLabel(month)}`, ok: 'Assign these',
      body: `${SS.ui.chips('from', [['last', 'Same as last month'], ['usual', 'What you usually spend']], start)}
        <p class="hint">Change any of these before you save. They replace what’s assigned now. ${esc(L.categoryName(SS.model.FIXED.tithing))} isn’t listed, because each paycheck sets it aside.</p>
        <div class="fill">${rows.map((r, i) => `<label><span>${esc(r.name)}</span><input type="text" inputmode="decimal" name="a${i}" value="${money.plain(r[start])}"></label>`).join('')}</div><p role="status" id="fill-sum"></p>`,
      onOpen(form) {
        const show = () => { const all = rows.reduce((s, r, i) => s + (money.parse(form.elements['a' + i].value) || 0), 0), left = m.toAssign + had - all; $('#fill-sum', form).innerHTML = `<strong>${money.fmt(all)}</strong> in all. ${left < 0 ? `That’s <strong>${money.fmt(-left)} more than you have</strong>.` : `${money.fmt(left)} left to assign.`}`; };
        form.addEventListener('input', e => { if (e.target.name === 'from') rows.forEach((r, i) => { form.elements['a' + i].value = money.plain(r[e.target.value]); }); show(); });
        form.addEventListener('focusin', e => { if (/^a\d/.test(e.target.name)) e.target.select(); });
        show();
      },
      onSubmit: async v => { done = await L.assignAll(month, new Map(rows.map((r, i) => { const c = readMoney(v['a' + i], 'a' + i, 0); return [r.id, c]; }))); },
    });
    if (done && done.count) toast('Assigned.', { action: 'Undo', onAction: () => done.undo().then(() => toast('Put back as it was.'), e => toast(SS.ui.friendly(e))) });
  };
  actions.move = () => moveDialog({});
  actions.cover = a => { const c = SS.app.L.budget.month(state.month).cats.get(a.dataset.cat); return moveDialog({ to: a.dataset.cat, cents: -c.available, title: `Cover ${SS.app.L.categoryName(a.dataset.cat)}` }); };
  SS.ui.moveDialog = moveDialog;
})(globalThis);
