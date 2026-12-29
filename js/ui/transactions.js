(function (root) {
  'use strict';
  const SS = root.SS, { money, dates, cards, model } = SS, { esc, icon, views, actions, state, opt } = SS.ui;
  const f = state.filter = { q: '', month: '', category: '', payee: '', method: '', status: '' };
  let limit = 150;

  function matches(L, t) {
    if (f.month && dates.monthOf(t.date) !== f.month) return false;
    if (f.payee && t.payee.toLowerCase() !== f.payee) return false;
    if (f.method && t.paymentMethodId !== f.method) return false;
    if (f.category && !SS.budgetLines(L.store, t).some(l => l.categoryId === f.category)) return false;
    if (f.status) { const p = L.payoffStatus(t); if (!p || p.status !== f.status) return false; }
    if (f.q) {
      const q = f.q.toLowerCase().trim(), r = L.receipt(t);
      const hay = [t.payee, t.note, money.plain(t.amountCents), money.fmt(t.amountCents), ...SS.budgetLines(L.store, t).map(l => L.categoryName(l.categoryId)), ...(r ? r.items.map(i => i.description) : [])].join('\n').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }
  const byDate = (a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (a.createdAt || '') < (b.createdAt || '') ? 1 : -1);

  function where(L, t) {
    if (t.type === 'income') return t.isPaycheck ? 'Paycheck' : 'Income';
    if (t.type === 'cardPayoff') return 'Card payoff';
    const names = SS.budgetLines(L.store, t).map(l => L.categoryName(l.categoryId));
    return (t.type === 'refund' ? 'Refund to ' : '') + names.join(', ');
  }
  function statusTag(p) {
    if (!p) return '';
    const part = p.status !== 'paid' && p.paidCents ? `, ${money.fmt(p.remainingCents)} left` : '';
    return `<span class="tag ${p.status}">${icon({ paid: 'check', readyToPay: 'due', waitingToPost: 'clock' }[p.status])}${cards.STATUS_LABEL[p.status]}${part}</span>`;
  }
  function row(L, t) {
    const m = t.paymentMethodId && L.store.raw(t.paymentMethodId), sign = t.type === 'income' || t.type === 'refund' ? '+' : '';
    return `<button type="button" class="tx" data-act="edit-tx" data-id="${t.id}"><span class="who">${esc(t.payee)}</span><span class="sub">${esc([where(L, t), m && m.name].filter(Boolean).join(' · '))}</span><span class="st">${statusTag(L.payoffStatus(t))}</span><span class="amt">${sign}${money.fmt(t.amountCents)}</span></button>`;
  }
  function list(L) {
    const all = L.store.all('Transaction').filter(t => matches(L, t)).sort(byDate);
    if (!all.length) return `<p class="empty">${L.store.all('Transaction').length ? 'No transactions match. Try fewer filters.' : 'No transactions yet. Add your first purchase to start.'}</p>`;
    let day = '', html = '';
    for (const t of all.slice(0, limit)) { if (t.date !== day) { day = t.date; html += `<h2 class="day">${esc(dates.dayLabel(day))}</h2>`; } html += row(L, t); }
    return `<p class="muted" role="status">${all.length} ${all.length === 1 ? 'transaction' : 'transactions'}</p>${html}${all.length > limit ? `<button type="button" class="btn" style="margin-top:16px" data-act="more-tx">Show more</button>` : ''}`;
  }

  views.transactions = {
    title: 'Transactions', icon: 'transactions',
    render(L) {
      const txs = L.store.all('Transaction');
      const months = [...new Set(txs.map(t => dates.monthOf(t.date)))].sort().reverse();
      const payees = new Map(txs.map(t => [t.payee.toLowerCase(), t.payee]));
      const sel = (name, label, options) => `<label>${label}<select data-filter="${name}">${opt('', 'All', !f[name])}${options}</select></label>`;
      return `<div class="head"><h1>Transactions</h1><span class="grow"></span><a class="btn" style="text-decoration:none;color:inherit" href="#import">${icon('import')}Import<span class="sr"> statements</span></a><div class="btnrow addbtns">${SS.ui.addButtons()}</div></div>
        ${SS.ui.payeeLinks('transactions')}
        <div class="filters"><label class="wide">Search<input type="search" data-filter="q" value="${esc(f.q)}"></label>
        ${sel('month', 'Month', months.map(m => opt(m, dates.monthLabel(m), m === f.month)).join(''))}
        ${sel('category', 'Category', L.tree({ archived: true }).filter(g => g.cats.length).map(g => `<optgroup label="${esc(g.group.name)}">${g.cats.map(c => opt(c.id, c.name, c.id === f.category)).join('')}</optgroup>`).join(''))}
        ${sel('payee', 'Payee', [...payees].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => opt(k, v, k === f.payee)).join(''))}
        ${sel('method', 'Payment method', L.methods({ archived: true }).map(m => opt(m.id, m.name, m.id === f.method)).join(''))}
        ${sel('status', 'Payoff status', Object.entries(cards.STATUS_LABEL).map(([k, v]) => opt(k, v, k === f.status)).join(''))}</div>
        <div id="txlist">${list(L)}</div>`;
    },
  };
  const refresh = () => { const el = SS.ui.$('#txlist'); if (el) el.innerHTML = list(SS.app.L); };
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.filter; if (k) { f[k] = e.target.value; limit = 150; refresh(); } });
  actions['more-tx'] = () => { limit += 300; refresh(); };
  actions['edit-tx'] = a => SS.ui.editTransaction({ id: a.dataset.id });
})(globalThis);
