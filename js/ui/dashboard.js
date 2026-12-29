(function (root) {
  'use strict';
  const SS = root.SS, { money, dates } = SS, { esc, icon, monthNav, amt, meter, views, state } = SS.ui;

  const addButtons = () => `${SS.native.on ? `<button type="button" class="btn" data-act="snap">${icon('camera')}Snap a receipt</button>` : ''}<button type="button" class="btn primary" data-act="add">${icon('plus')}Add transaction</button>`;

  /* One amber line per card with something Ready to pay: the same reminders the phone sends. */
  function payoffBanners(L) {
    return L.cards().filter(s => s.readyCents > 0).map(s => {
      const since = s.purchases.filter(p => p.status === 'readyToPay').map(p => p.readyOn).sort()[0];
      return `<div class="banner"><span><strong>${esc(s.card.name)}: ${money.fmt(s.readyCents)} is ready to pay</strong> since ${esc(dates.dayShort(since))}</span><button type="button" class="btn small" data-act="payoff" data-card="${s.card.id}">Record payoff</button></div>`;
    }).join('');
  }

  function byCategory(L, m) {
    const rows = [];
    for (const { cats } of L.tree({ archived: true })) for (const c of cats) {
      const x = m.cats.get(c.id);
      if (!x || !(x.carried || x.assigned || x.spent)) continue;
      const have = x.carried + x.assigned;
      rows.push(`<div class="meter-row"><span>${esc(c.name)}</span>${meter(x.spent, have)}<span class="of">${money.fmt(x.spent)} of ${money.fmt(have)}</span><span class="left${x.available < 0 ? ' neg' : ''}">${x.available < 0 ? money.fmt(-x.available) + ' over' : money.fmt(x.available) + ' left'}</span></div>`);
    }
    return rows.length ? `<div class="meters">${rows.join('')}</div>` : `<p class="empty">Nothing budgeted or spent in ${esc(dates.monthLabel(m.month))} yet. <a href="#budget">Assign money to your categories</a> to start.</p>`;
  }

  function overMonths(L, month) {
    const months = [5, 4, 3, 2, 1, 0].map(n => dates.addMonths(month, -n)), data = months.map(m => L.budget.month(m));
    const max = Math.max(1, ...data.map(d => d.spentTotal));
    if (!data.some(d => d.spentTotal > 0)) return '<p class="empty">Your spending from month to month will show here.</p>';
    const cols = data.map((d, i) => `<div class="col${i === 5 ? ' now' : ''}" tabindex="0" aria-label="${esc(dates.monthLabel(d.month))}: ${money.fmt(d.spentTotal)}"><b class="${i === 5 ? '' : 'tip'}">${money.fmt(d.spentTotal)}</b><i style="height:${(Math.max(0, d.spentTotal) / max * 82).toFixed(1)}%"></i></div>`).join('');
    const [a, b, c] = data.slice(3);
    const rows = [];
    for (const { cats } of L.tree({ archived: true })) for (const cat of cats) {
      const v = [a, b, c].map(d => (d.cats.get(cat.id) || { spent: 0 }).spent);
      if (v.some(Boolean)) rows.push({ name: cat.name, v });
    }
    const change = v => { const d = v[2] - v[1]; return d === 0 ? 'Same' : (d > 0 ? '+' : '−') + money.fmt(Math.abs(d)); };
    return `<div class="columns">${cols}</div><div class="col-names" aria-hidden="true">${months.map(m => `<span>${esc(dates.monthShort(m))}</span>`).join('')}</div>
      <div class="scroll"><table class="tbl"><thead><tr><th scope="col">Category</th><th scope="col" class="num opt">${esc(dates.monthShort(a.month))}</th><th scope="col" class="num">${esc(dates.monthShort(b.month))}</th><th scope="col" class="num">${esc(dates.monthShort(c.month))}</th><th scope="col" class="num">Change</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th scope="row">${esc(r.name)}</th><td class="num opt">${money.fmt(r.v[0])}</td><td class="num">${money.fmt(r.v[1])}</td><td class="num">${money.fmt(r.v[2])}</td><td class="num muted">${change(r.v)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function payees(L, month) {
    const top = L.budget.topPayees(month, 6);
    if (!top.length) return '<p class="empty">No purchases this month.</p>';
    return `<ul class="payees">${top.map(p => `<li><span>${esc(p.payee)}</span><span class="num">${money.fmt(p.cents)}</span>${meter(p.cents, top[0].cents)}</li>`).join('')}</ul>`;
  }

  function goalRow(L, g, month, buttons = '') {
    const s = L.goalState(g, month), done = s.left === 0;
    const plan = done ? 'Reached' : s.late ? `${money.fmt(s.left)} to go, past its date` : s.perMonth ? `${money.fmt(s.left)} to go: ${money.fmt(s.perMonth)} a month until ${esc(dates.monthLabel(dates.monthOf(g.targetDate)))}` : `${money.fmt(s.left)} to go`;
    return `<div class="goal"><div class="goal-top"><h3>${esc(s.name)}</h3><span><b>${money.fmt(s.saved)}</b> <span class="muted">of ${money.fmt(g.targetCents)}</span></span></div>${meter(Math.min(s.saved, g.targetCents), g.targetCents)}<p class="muted">${plan}</p>${buttons}</div>`;
  }

  function tithing(L, month) {
    const s = L.settings(), y = month.slice(0, 4), t = L.budget.tithing(y, s.tithingRatePercent), name = L.categoryName(SS.model.FIXED.tithing);
    return `<section class="sect"><h2>${esc(name)}</h2><dl class="kv"><dt>${t.owed < 0 ? 'Given ahead' : 'Owed'}</dt><dd>${money.fmt(Math.abs(t.owed))}</dd><dt>Given in ${y}</dt><dd>${money.fmt(t.givenYear)}</dd><dt>${s.tithingRatePercent}% of ${y} paychecks</dt><dd>${money.fmt(t.expectedYear)}</dd></dl>
      ${t.owed > 0 ? `<button type="button" class="btn small" style="margin-top:10px" data-act="give" data-cents="${t.owed}">Record ${L.fastUsual(t.owed) ? 'tithing and fast offering' : 'tithing given'}</button>` : ''}</section>`;
  }

  function cardsOwed(L) {
    const list = L.cards();
    if (!list.length) return '';
    return `<section class="sect"><h2>Credit cards</h2><table class="tbl"><thead><tr><th scope="col">Card</th><th scope="col" class="num">Waiting to post</th><th scope="col" class="num">Ready to pay</th></tr></thead><tbody>${list.map(s => `<tr><th scope="row">${esc(s.card.name)}</th><td class="num">${money.fmt(s.waitingCents)}</td><td class="num">${money.fmt(s.readyCents)}</td></tr>`).join('')}</tbody></table></section>`;
  }

  views.dashboard = {
    title: 'Dashboard', icon: 'dashboard',
    render(L) {
      const m = L.budget.month(state.month);
      let left = 0; for (const c of m.cats.values()) left += c.available;
      const goals = L.goals();
      return `<div class="head">${monthNav(state.month)}<span class="grow"></span><div class="btnrow addbtns">${addButtons()}</div></div>
        ${payoffBanners(L)}
        <div class="figs"><div class="fig${m.toAssign < 0 ? ' neg' : ''}"><b>${money.fmt(m.toAssign)}</b><span>To assign</span></div><div class="fig"><b>${money.fmt(m.spentTotal)}</b><span>Spent</span></div><div class="fig${left < 0 ? ' neg' : ''}"><b>${money.fmt(left)}</b><span>Left in categories</span></div></div>
        ${m.toAssign < 0 ? `<p class="warn">You’ve assigned ${money.fmt(-m.toAssign)} more than you have. Take it back from a category.</p>` : ''}
        <section class="sect"><h2>Spent and budgeted</h2>${byCategory(L, m)}</section>
        <div class="cols"><div>${tithing(L, state.month)}</div><div>${cardsOwed(L)}</div></div>
        <div class="cols"><section class="sect"><h2>Month to month</h2>${overMonths(L, state.month)}</section>
        <div><section class="sect"><h2>Top payees</h2>${payees(L, state.month)}</section>
        ${goals.length ? `<section class="sect"><h2>Savings goals</h2>${goals.map(g => goalRow(L, g, state.month)).join('')}</section>` : ''}</div></div>`;
    },
  };
  SS.ui.goalRow = goalRow; SS.ui.addButtons = addButtons;
})(globalThis);
