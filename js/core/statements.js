/* Importing bank and card statements.

   lines() turns the text of a PDF into lines, read() finds the transactions in them, plan() works out
   what each one should become, and apply() saves them all at once.

   No bank is named here. read() looks for what statements have in common (a date, words, an amount) and
   then proves it: the opening balance plus everything it read has to come to the closing balance. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { ids, dates, money, model, need, clean } = SS;

  /* ---------------- PDF text to lines ---------------- */
  /* pages: [[{str, x, y, w}]] in PDF units, y going up. Wide gaps become tabs. at, when given, gets
     where each line is: {page, y}. */
  function lines(pages, at = []) {
    const out = [];
    for (const [n, page] of pages.entries()) {
      const items = page.filter(i => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
      let row = [], y = null;
      const flush = () => {
        row.sort((a, b) => a.x - b.x);
        let text = '', end = null;
        for (const i of row) { const gap = end === null ? 0 : i.x - end; text += (gap > 8 ? '\t' : gap > 1 ? ' ' : '') + i.str; end = i.x + i.w; }
        if (text.trim()) { out.push(text.trim()); at.push({ page: n, y }); }
        row = [];
      };
      for (const i of items) { if (y === null || Math.abs(i.y - y) > 3) { flush(); y = i.y; } row.push(i); }
      flush();
    }
    return out;
  }

  /* ---------------- lines to transactions ---------------- */
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MON = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?';
  const DAY = `(?:\\d{1,2}[/-]\\d{1,2}(?:[/-](?:\\d{4}|\\d{2}))?|${MON}\\s+\\d{1,2}(?:,\\s*\\d{4})?)(?![\\d/])`;
  const FULL = `(?:\\d{1,2}[/-]\\d{1,2}[/-](?:\\d{4}|\\d{2})|${MON}\\s+\\d{1,2},?\\s+\\d{4})(?!\\d)`;
  const AMT = '(?:[-−+(]\\s*)?\\$?\\s?-?(?:\\d{1,3}(?:,\\d{3})+|\\d*)\\.\\d\\d(?!\\d|%)\\)?(?:\\s?(?:CR\\b|-(?=\\s|$)))?';
  const ROW = new RegExp(`^(${DAY})(?:\\s+(${DAY}))?\\s+(.+?)\\s+(${AMT})(?:\\s+(${AMT}))?$`, 'i');
  /* A box printed beside the list, such as a card's rewards, ends up on the same line: a date, words,
     the amount, then more words. The line ends at the amount. */
  const BESIDE = new RegExp(`^(${DAY}(?=.*?[a-z]{2}.*?\\t${AMT}\\t)(?:(?!\\t${AMT}\\t).)*[a-z]{2}(?:(?!\\t${AMT}\\t).)*\\t${AMT})\\t(?=[^\\t]*[a-z]{3}).*$`, 'i');
  const HAS_AMT = new RegExp(`(?:^|\\s)${AMT}`), STARTS_DAY = new RegExp('^' + DAY, 'i');
  const PERIOD = new RegExp(`(${FULL})\\s*(?:-|–|—|to|thru|through)\\s*(${FULL})`, 'i');
  const DEBIT = /\b(?:debit card|check ?card|(?:visa|mastercard|mc) debit|(?:dbt|debit|db) ?crd|card purchases?|pin purchase|point of sale|pos)\b/i;
  const NOT_A_ROW = /^(?:(?:beginning|opening|previous|starting|ending|closing|new)\s+balance|balance\s+(?:forward|brought)|total\b)/i;

  function day(text, end) {
    let y, m, d, x;
    if ((x = /^(\d+)[/-](\d+)(?:[/-](\d+))?$/.exec(text))) [m, d, y] = [+x[1], +x[2], x[3] && +x[3]];
    else if ((x = /^([a-z]{3})[a-z]*\.?\s+(\d+)(?:,?\s+(\d+))?$/i.exec(text))) [m, d, y] = [MONTHS.indexOf(x[1].toLowerCase()) + 1, +x[2], x[3] && +x[3]];
    else return null;
    const make = yr => `${yr}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (y) y = y < 100 ? 2000 + y : y;
    else { y = +end.slice(0, 4); if (make(y) > dates.addDays(end, 10)) y--; }        // December on a January statement
    return dates.isDay(make(y)) ? make(y) : null;
  }
  function amount(text) {
    const c = money.parse(text.replace(/[^\d.,]/g, '').replace(/^,/, ''));
    return c === null ? null : { cents: c, sign: /[-−(]/.test(text) ? -1 : /\+|CR/i.test(text) ? 1 : 0, cr: /CR/i.test(text) };
  }
  function balance(text, label) {
    const m = new RegExp(`(?:${label})\\s+balance(?:\\s+(?:as of|on)\\s+${FULL})?:?[\\s=]*(${AMT})`, 'i').exec(text), a = m && amount(m[1]);
    return a ? (a.sign < 0 || a.cr ? -a.cents : a.cents) : null;
  }

  /* Returns {kind: 'card'|'bank', last4, start, end, opening, closing, off, rows: [{date, text, cents, out, card}]}.
     card is there when an account's statement says the purchase was made with its debit card.
     out means a purchase on a card, or money leaving an account. off is how far the rows are from the
     closing balance: 0 when everything adds up, null when the statement doesn't give both balances. */
  function read(list, today = dates.today()) {
    const all = list.map(l => l.replace(/[\u00a0\u2002-\u200a]/g, ' ')), cut = all.map(l => l.replace(BESIDE, '$1'));
    const a = readLines(cut, today, all);
    if (a.off === 0 || cut.every((l, i) => l === all[i])) return a;
    const b = readLines(all, today, all);
    return b.off === 0 ? b : a;
  }
  function readLines(all, today, full) {
    const text = full.join('\n');
    if (!/[a-z]{3}/i.test(text)) throw new SS.BadData('This PDF is a picture of a statement, so there’s no text to read. Download the PDF from your bank’s website instead.');
    const kind = /minimum payment/i.test(text) && /credit limit|new balance/i.test(text) ? 'card' : 'bank';
    const p = PERIOD.exec(text), end = (p && day(p[2].replace(/\s+/g, ' '), today)) || today, start = p && day(p[1].replace(/\s+/g, ' '), today);
    const l4 = /(?:ending\s+in:?|last\s+four:?|[xX*•]{3,}[\s-]*)\s*(\d{4})\b/i.exec(text);
    const opening = balance(text, 'previous|beginning|opening|starting'), closing = balance(text, kind === 'card' ? 'new|closing|ending' : 'ending|closing|new');

    const rows = [];
    let section = 0, running = opening, byCard = false;
    for (const [line, l] of all.entries()) {
      const m = ROW.exec(l);
      if (!m) {
        /* A heading such as "Deposits and additions" says which way unsigned amounts below it go. */
        if (l.length < 60 && !HAS_AMT.test(l) && !STARTS_DAY.test(l)) {
          const plus = kind === 'card' ? /purchases|transactions|charges|fees|advances/i.test(l) : /deposits|credits|additions/i.test(l);
          const minus = kind === 'card' ? /payments|credits/i.test(l) : /withdrawals|debits|checks|subtractions|payments|purchases|fees/i.test(l);
          if (kind === 'card' ? plus || minus : plus !== minus) { section = minus ? -1 : 1; byCard = minus && DEBIT.test(l); }
        }
        continue;
      }
      const words = m[3].trim(), a = amount(m[4]), b = m[5] ? amount(m[5]) : null;
      if (!/[a-z]{2}/i.test(words) || NOT_A_ROW.test(words) || !a) continue;
      const date = day(m[1].replace(/\s+/g, ' '), end);
      /* Words such as "Jan 14, 2027 is your due date" can look like a row, but fall outside the statement. */
      if (!date || date > dates.addDays(end, 3) || (start && date < dates.addDays(start, -60))) continue;
      /* change is what it did to the balance: up is money in for an account, and more owed on a card. */
      let change = a.sign * (kind === 'card' && a.cr ? -1 : 1) || section || (kind === 'card' ? 1 : -1);
      const after = b && (b.sign < 0 ? -b.cents : b.cents);
      if (after !== null && running !== null && Math.abs(after - running) === a.cents) change = Math.sign(after - running) || change;
      if (after !== null) running = after;
      const out = kind === 'card' ? change > 0 : change < 0;
      if (a.cents) rows.push({ date, text: words, cents: a.cents, out, line, ...(kind === 'bank' && out && (byCard || DEBIT.test(words)) ? { card: true } : {}) });
    }
    if (!rows.length) throw new SS.BadData('No transactions were found in this PDF. It may not be a statement, or its layout can’t be read yet.');
    const d = { kind, last4: l4 ? l4[1] : '', start: start || rows.reduce((d, r) => (r.date < d ? r.date : d), end), end, opening, closing, rows };
    d.off = offBy(d);
    return d;
  }
  /* How far what was read is from the closing balance, or null when a balance is missing. */
  function offBy({ kind, opening, closing, rows }) {
    if (opening == null || closing == null) return null;
    return closing - opening - rows.filter(r => !r.gone).reduce((s, r) => s + (r.out === (kind === 'card') ? r.cents : -r.cents), 0);
  }

  /* ---------------- corrections by hand ---------------- */
  /* A corrected row remembers what was read (was), so the same statement is still recognized later. */
  function fixRow(d, i, { date, payee, cents, out }) {
    need(dates.isDay(date), 'Enter the date.', 'date');
    need(clean(payee), 'Enter a payee.', 'payee');
    need(money.isCents(cents) && cents > 0, 'Enter an amount above $0.', 'amount');
    const r = i === null ? { id: ids.uuid(), text: 'Added by hand' } : d.rows[i];
    if (i === null) d.rows.push(r);
    else if (!r.id && !r.was) r.was = { date: r.date, cents: r.cents, out: r.out };
    Object.assign(r, { date, payee: clean(payee), cents, out, gone: false });
    d.off = offBy(d);
  }
  function recheck(d) { d.off = offBy(d); }
  function removeRow(d, i) { d.rows[i].gone = true; recheck(d); }
  function fixBalances(d, opening, closing) { d.opening = opening; d.closing = closing; d.off = offBy(d); }

  /* ---------------- names and guesses ---------------- */
  const STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
  const caps = (w, i) => (i && /^(?:AND|OF|THE|FOR)$/.test(w) ? w.toLowerCase() : /[a-z]/.test(w) || (w.length <= 3 && !/[AEIOUY]/.test(w)) ? w : w.charAt(0) + w.slice(1).toLowerCase().replace(/'(\w)(?=\w)/, (_, c) => "'" + c.toUpperCase()));
  /* "EXAMPLE FUEL #0101  SPRINGFIELD  ID" to "Example Fuel". The same shop always gives the same name. */
  function nameOf(text, kind) {
    let s = kind === 'card' ? text.split('\t')[0] : text.replace(/\t/g, ' ').replace(/(\S)\s(?:WEB|PPD|CCD|TEL|CTX)\b.*$/, '$1');
    s = s.replace(/^zel(?:le)?\s*\*\s*/i, 'Zelle ').replace(/^(?:sq|tst|py|pl|wl|sp|pp|paypal|dd|ic|fsp|in)\s*\*\s*/i, '');
    s = s.replace(/^([^*]{4,}?)\s*\*\s*(?=\S*\d).*$/, '$1').replace(/\*/g, ' ').replace(/(\S)\s*#.*$/, '$1').replace(/(\S)\s+\d{3,}\b.*$/, '$1');
    let w = s.split(/\s+/).filter(x => x && !(x.length >= 6 && /\d/.test(x) && /[a-z]/i.test(x)));
    if (kind === 'card' && w.length > 1 && STATES.has(w[w.length - 1])) w = w.slice(0, -1);
    return clean(w.map(caps).join(' ')) || clean(text);
  }
  const PAYMENT = /payment|pymt|\bpmt|autopay|thank you/i;
  const CARD_BILL = /\bcard|crcard|capital one|\bciti|\bchase|\bamex|american express|discover|barclay|synchrony/i;
  const TRANSFER = /transfer|xfer|trnsfr/i, PERSON = /zel(?:le)?\b|venmo|cash app|paypal/i, PAYROLL = /payroll|salary|direct dep|\bwages\b/i;
  /* First guesses for the categories the app starts with. What you pick for a payee replaces them. */
  const GUESSES = [
    ['Subscriptions', /\bclaude\b|anthropic|(?:amazon|amzn)\s+prime|prime video|\bsubscription/i],
    ['Eating out', /panda|wendy|mcdonald|burger|taco|pizza|subway|chick-?fil|starbucks|dutch bros|cafe|coffee|restaurant|grill|chipotle|arby|kfc|sonic|domino|diner|doordash|grubhub/i],
    ['Fuel', /\bgas\b|\bfuel|maverik|chevron|\bshell\b|exxon|conoco|sinclair|texaco|phillips 66|\bbp\b|7-eleven|circle k|pilot|love's/i],
    ['Home improvement', /home depot|\blowe'?s\b(?! food)|menards|hardware|harbor freight/i],
    ['Gym', /\bgym|fitness|crossfit|\byoga\b/i],
    ['Groceries', /albertson|grocer|supercenter|walmart|wal-mart|winco|kroger|safeway|smith's|fred meyer|trader joe|whole foods|costco whse|aldi|market|foods/i],
    ['Internet and phone', /sparklight|comcast|xfinity|spectrum|centurylink|verizon|t-mobile|at&t|\batt\b|internet|wireless|mobile/i],
    ['Rent or mortgage', /paylease|\brent|mortgage|apartment|prop(?:ert|e\b)|realty/i],
    ['Utilities', /power|electric|\bwater|sewer|sanitation|natural gas|energy|utilit/i],
    ['Car insurance', /state farm|geico|progressive|allstate|farmers ins|insurance/i],
    ['Car repairs', /o'reilly|autozone|napa auto|jiffy|les schwab|tire|\bauto\b/i],
    ['Health', /walgreens|\bcvs\b|pharmacy|clinic|dental|medical|doctor|hospital|fitness|\bgym/i],
    ['Clothing', /old navy|clothing|\bshoes?\b|kohl|ross stores|tj ?maxx/i],
    ['Fun', /steam|netflix|spotify|hulu|disney|cinema|theat|nintendo|playstation|xbox/i],
  ];
  function guess(L, name) {
    if (/church(?!'?s\b)|jesus ?christ|tith|fast offering/i.test(name)) return model.FIXED.tithing;
    if (/pathway|tuition|\buniversity\b|\bcollege\b/i.test(name)) { const c = L.categories().find(x => /^tuition$/i.test(x.name)); return c ? c.id : null; }
    for (const [cat, words] of GUESSES) {
      const c = words.test(name) && L.categories().find(x => x.name.toLowerCase() === cat.toLowerCase());
      if (c) return c.id;
    }
    return null;
  }

  /* ---------------- deciding what each one becomes ---------------- */
  const OPENING = 'balance before statement', START = 'Starting money', MONEY = 'starting money ';
  const gap = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / 864e5);
  const accountName = d => `${d.kind === 'card' ? 'Credit card' : 'Account'}${d.last4 ? ' ending in ' + d.last4 : ''}`;
  const isCredit = (L, id) => { const m = L.store.get(id); return !!m && m.kind === 'credit'; };

  /* The payment method a statement belongs to: the one used last time, or the only card there is.
     'none' is an account nothing is paid from, such as savings. */
  function accountFor(L, d) {
    const fits = L.methods().filter(m => (m.kind === 'credit') === (d.kind === 'card') && m.kind !== 'cash');
    const same = d.last4 && fits.find(m => m.last4 === d.last4);
    if (same) return same.id;
    if (d.last4 && (L.settings().savingsLast4 || []).includes(d.last4)) return 'none';
    const free = fits.filter(m => !m.last4);
    return d.kind === 'card' && fits.length === 1 && free.length === 1 ? free[0].id : '';
  }

  /* Where a card's old balance goes: a category called Card balance, made when an import first uses it. */
  const BALANCE = ['Credit cards', 'Card balance'];
  function balanceCategory(L) {
    const made = L.starterCategory(...BALANCE, 0), live = L.categories();
    return live.find(c => c.id === made.id) || live.find(c => c.name.toLowerCase() === made.name.toLowerCase()) || made;
  }
  async function makeBalanceCategory(L) {
    const c = L.starterCategory(...BALANCE, 0);
    if (!L.store.get(c.groupId)) await L.store.commit([{ id: c.groupId, rec: 'CategoryGroup', name: BALANCE[0], archived: false, sortOrder: 1 + Math.max(-1, ...L.groups({ archived: true }).map(g => g.sortOrder)) }]);
    await L.store.commit([c]);
  }

  /* The debit card for an account, when its purchases are kept apart from the account's own payments:
     the one used last time. The first time, the only debit card there is, if the statement shows
     debit card purchases. '' is an account without a card, or one whose purchases stay together. */
  function debitFor(L, d) {
    if (d.kind !== 'bank' || !d.methodId || d.methodId === 'none') return '';
    const list = debitCards(L, d), same = d.last4 && list.find(m => m.accountLast4 === d.last4);
    if (same) return same.id;
    const own = L.store.get(d.methodId), free = list.filter(m => !m.last4 && !m.accountLast4);
    return d.rows.some(r => r.card) && own && own.kind === 'ach' && !own.last4 && list.length === 1 && free.length === 1 ? free[0].id : '';
  }
  const debitCards = (L, d) => L.methods().filter(m => m.kind === 'debit' && m.id !== d.methodId);
  const byDebit = (d, e) => !!(d.debitId && d.methodId !== 'none' && d.debitId !== d.methodId && e.debit && spent(e));
  const spent = e => e.as === 'gift' || e.as.startsWith('cat:');

  /* docs: what read() gave, each with a methodId, and a debitId to keep debit card purchases apart. Returns one entry for each transaction. entry.as is
     what it becomes: 'cat:<id>' (spending, or a refund when money came in), 'payoff:<card id>',
     'gift' (tithing with e.fast of it a fast offering), 'paycheck', 'income', 'skip', or '' when it needs a person to say. entry.why explains a skip.
     entry.debit says it was bought with the debit card.
     kept: entries the person already chose for, by id. keptDebit: the same for entry.debit, and keptFast for entry.fast. */
  function plan(L, docs, kept = new Map(), keptDebit = new Map(), keptFast = new Map()) {
    const { store } = L, txs = store.all('Transaction'), out = [], seen = new Map();
    const order = docs.map((d, i) => i).sort((a, b) => (docs[a].kind === docs[b].kind ? (docs[a].start < docs[b].start ? -1 : 1) : docs[a].kind === 'card' ? -1 : 1));
    const live = id => { const c = id && store.get(id); return !!c && c.rec === 'Category' && !c.archived; };
    const last = new Map();
    for (const t of txs) if (t.importKey) { const b = last.get(t.importKey); if (!b || t.date >= b.date) last.set(t.importKey, t); }
    const payoffs = txs.filter(t => t.type === 'cardPayoff').map(t => ({ date: t.date, cents: t.amountCents, card: t.paymentMethodId }));
    const nearest = (list, ok, date) => list.filter(ok).sort((a, b) => gap(a.date, date) - gap(b.date, date))[0];
    const incomes = [...txs.filter(t => t.type === 'income'), ...docs.filter(d => d.kind === 'bank').flatMap(d => d.rows.filter(r => !r.out && !r.gone).map(r => ({ date: r.date, amountCents: r.cents })))];
    const typed = new Set(txs.filter(t => !t.importKey && t.type !== 'cardPayoff' && t.payee !== START));

    for (const i of order) {
      const d = docs[i], here = d.rows.filter(r => !r.gone), method = d.methodId && d.methodId !== 'none' ? d.methodId : null;
      if (d.kind === 'card' && d.opening > 0) {
        const from = here.reduce((x, r) => (r.date < x ? r.date : x), d.start), id = ids.derived('statement-opening', d.last4 || method || '', d.start);
        const earlier = txs.some(t => method && t.paymentMethodId === method && t.date < from) || out.some(e => e.doc !== i && docs[e.doc].kind === 'card' && docs[e.doc].last4 === d.last4 && docs[e.doc].methodId === d.methodId);
        if (!earlier && !store.get(id)) out.push({ id, doc: i, date: from, cents: d.opening, out: true, opening: true, payee: `Balance before ${dates.dayShort(d.start)}`, key: OPENING, text: 'What the card already owed when this statement began', as: 'cat:' + (last.has(OPENING) && live(last.get(OPENING).categoryId) ? last.get(OPENING).categoryId : balanceCategory(L).id) });
      }
      /* With no starting money entered, what an account held when its first statement began is that. If an
         older statement comes in later, its own opening balance takes over. */
      let lump = null;
      if (d.kind === 'bank' && !startOf(L)) {
        const acct = d.last4 || d.methodId || '', key = MONEY + acct, from = here.reduce((x, r) => (r.date < x ? r.date : x), d.start), id = ids.derived('statement-money', acct, d.start);
        const had = txs.find(t => t.importKey === key);
        if (had && had.amountCents === d.closing && gap(had.date, d.end) <= 5 && had.date > d.start) lump = had;
        const earlier = (had && !lump) || txs.some(t => method && t.paymentMethodId === method && t.date < from) || out.some(e => e.doc !== i && e.key === key);
        if (d.opening > 0 && !earlier && !store.get(id)) out.push({ id, doc: i, date: from, cents: d.opening, out: false, opening: true, payee: START, key, text: 'What the account held when this statement began', as: 'income' });
      }
      const older = d.kind === 'card' && method ? txs.find(t => t.importKey === OPENING && t.paymentMethodId === method && t.amountCents === d.closing && gap(t.date, d.end) <= 5 && t.date > d.start) : null;
      d.replaces = older ? older.id : lump ? lump.id : null;          // this statement has the purchases that lump stood for

      for (const [row, r] of d.rows.entries()) {
        const name = r.payee || nameOf(r.text, d.kind), key = clean(name.toLowerCase()), text = clean(r.text), read = r.was || r;
        const sig = [d.kind, d.last4, read.date, read.cents, read.out, text].join('|'), n = seen.get(sig) || 0;
        if (!r.id) seen.set(sig, n + 1);
        if (r.gone) continue;
        const e = { id: r.id || ids.derived('statement', sig, String(n)), doc: i, row, date: r.date, cents: r.cents, out: r.out, payee: name, key, text, as: '' };
        out.push(e);
        const was = last.get(key), before = store.raw(e.id);
        if (was && !r.payee) e.payee = was.payee;
        if (d.kind === 'bank' && r.out) e.debit = !!r.card || !!(was && d.debitId && was.paymentMethodId === d.debitId);
        const skip = why => { e.as = 'skip'; e.why = why; };

        if (before && !(before.deleted && before.cleared)) { skip(before.deleted ? 'You added this before, then deleted it' : 'Already added'); e.known = !before.deleted; continue; }
        const bill = d.kind === 'card' ? !r.out && PAYMENT.test(r.text) : r.out && CARD_BILL.test(r.text.replace(new RegExp(DEBIT, 'gi'), ' ')) && !PERSON.test(r.text);
        if (bill) {
          const side = d.kind === 'card' ? 'onCard' : 'onBank';
          const p = nearest(payoffs, x => !x[side] && x.cents === r.cents && gap(x.date, r.date) <= 5 && (d.kind === 'bank' || !method || x.card === method || x.card === 'doc' + i), r.date);
          if (p) { p[side] = true; skip(d.kind === 'card' ? 'This payoff is already recorded' : 'This is the payoff on your card’s statement'); continue; }
          if (d.kind === 'card') { payoffs.push({ date: r.date, cents: r.cents, card: method || 'doc' + i, onCard: true }); e.as = 'payoff:' + (method || ''); }
          else {
            const cards = L.methods().filter(m => m.kind === 'credit'), low = r.text.toLowerCase();
            const named = cards.filter(m => m.name.toLowerCase().split(/\W+/).some(w => w.length >= 4 && w !== 'card' && w !== 'credit' && low.includes(w)));
            const card = named.length === 1 ? named[0] : !named.length && cards.length === 1 ? cards[0] : null;
            if (card) e.as = 'payoff:' + card.id;
          }
          continue;
        }
        /* The same amount entered by hand around then: typed on the day, posted a few days later. */
        const t = nearest([...typed], x => x.amountCents === r.cents && (x.type === 'expense') === r.out && x.date >= dates.addDays(r.date, -6) && x.date <= dates.addDays(r.date, 2)
          && (d.kind === 'card' ? !method || x.paymentMethodId === method : !isCredit(L, x.paymentMethodId)), r.date);
        if (t) { typed.delete(t); skip(`Looks like ${t.payee} on ${dates.dayShort(t.date)}, which you entered`); continue; }
        if (d.kind === 'bank' && TRANSFER.test(r.text) && !PERSON.test(r.text)) { skip('Looks like a transfer between your own accounts'); continue; }
        if (d.kind === 'bank' && !r.out) {
          e.as = was && was.type === 'income' ? (was.isPaycheck ? 'paycheck' : 'income') : was && was.type === 'refund' && live(was.categoryId) ? 'cat:' + was.categoryId : PAYROLL.test(r.text) ? 'paycheck' : 'income';
          continue;
        }
        const cat = L.ruleFor(e.payee) || L.ruleFor(name) || (was && live(was.categoryId) && was.categoryId) || L.suggestCategory(e.payee) || guess(L, name);
        if (cat) e.as = 'cat:' + cat;
        const fast = cat === model.FIXED.tithing && r.out ? L.fastIn(e.cents, e.date, incomes) : 0;
        if (fast) { if (fast < e.cents) { e.as = 'gift'; e.fast = fast; } else e.as = 'cat:' + L.fastCategory().id; }
      }
    }
    for (const e of out) { const k = kept.get(e.id); if (k !== undefined) { e.as = k; e.touched = true; } if (keptDebit.has(e.id)) { e.debit = keptDebit.get(e.id); e.debitSet = true; }
      if (keptFast.has(e.id)) { e.fast = Math.min(keptFast.get(e.id), e.cents); e.fastSet = true; } else if (e.as === 'gift' && e.fast === undefined) e.fast = L.fastUsual(e.cents); }
    return out;
  }

  /* Starting money covers everything up to the day it was entered. Bringing in what happened before
     then would count it twice, so the starting money moves back to the first of those days, and
     grows or shrinks by what went out or came in since. */
  function startOf(L) { return L.store.all('Transaction').filter(t => t.type === 'income' && t.payee === START && !t.importKey).sort((a, b) => (a.date < b.date ? -1 : 1))[0] || null; }
  function earlier(L, docs, entries) {
    const start = startOf(L);
    if (!start) return null;
    const list = entries.filter(e => e.as !== 'skip' && e.date < start.date);
    if (!list.length) return null;
    let cash = 0;
    for (const e of list) {
      if (e.as.startsWith('payoff:')) cash -= e.cents;
      else if (docs[e.doc].kind === 'bank') cash += e.out ? -e.cents : e.cents;
    }
    return { start, count: list.length, date: list.reduce((d, e) => (e.date < d ? e.date : d), start.date), amountCents: start.amountCents - cash };
  }

  /* ---------------- saving ---------------- */
  /* before: 'move' or 'skip', for entries from before the starting money. Everything is worked out on
     a copy first and then saved in one go, so a problem halfway leaves nothing behind. */
  async function apply(L, docs, entries, { before = 'move' } = {}) {
    const start = startOf(L), use = entries.filter(e => e.as !== 'skip' && !(before === 'skip' && start && e.date < start.date));
    need(use.length, 'There’s nothing to add.');
    for (const e of use) {
      const d = docs[e.doc];
      need(d.kind !== 'card' || isCredit(L, d.methodId), `Pick which card the statement for ${accountName(d).toLowerCase()} is.`);
      need(d.methodId, `Pick which account the statement for ${accountName(d).toLowerCase()} is.`);
      need(d.kind === 'card' || d.methodId !== 'none' || !spent(e), `${e.payee} on ${dates.dayShort(e.date)} needs a payment method. Pick one for ${accountName(d).toLowerCase()}.`);
    }
    const blank = use.filter(e => !e.as || e.as === 'payoff:' && docs[e.doc].kind !== 'card').length;
    need(!blank, `${blank} ${blank === 1 ? 'transaction still needs' : 'transactions still need'} a category.`);

    const copy = L.store.fork(), D = new SS.Ledger(copy, { today: L.today });
    const owed = balanceCategory(D).id;
    if (!copy.get(owed) && use.some(e => e.as === 'cat:' + owed)) await makeBalanceCategory(D);
    const move = before === 'move' ? earlier(L, docs, use) : null;
    if (move) {
      need(move.amountCents > 0, 'More came in than your starting money can account for. Leave out the earlier transactions instead.');
      await D.saveTransaction({ ...move.start, date: move.date, amountCents: move.amountCents });
    }
    for (const id of new Set(use.map(e => docs[e.doc].replaces))) if (id) await D.deleteTransaction(id);
    /* In date order, purchases first, so each payoff covers what was on the card that day. */
    const late = e => (e.as.startsWith('payoff:') ? 1 : 0);
    for (const e of [...use].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : late(a) - late(b)))) {
      const d = docs[e.doc], method = d.methodId === 'none' ? null : d.methodId, [what, id] = e.as.split(':');
      const common = { newId: e.id, importKey: e.key, date: e.date, amountCents: e.cents, payee: e.payee, note: e.text };
      if (what === 'gift') {
        const items = D.giftParts(e.cents, e.fast || 0);
        await D.saveTransaction({ ...common, type: 'expense', paymentMethodId: byDebit(d, e) ? d.debitId : method, ...(items.length > 1 ? { split: { items } } : { categoryId: items[0].categoryId }) });
      } else if (what === 'cat') await D.saveTransaction({ ...common, type: e.out ? 'expense' : 'refund', paymentMethodId: byDebit(d, e) ? d.debitId : method, categoryId: id });
      else if (what === 'payoff') await D.saveTransaction({ ...common, payee: '', type: 'cardPayoff', paymentMethodId: d.kind === 'card' ? method : id });
      else await D.saveTransaction({ ...common, type: 'income', paymentMethodId: method, isPaycheck: what === 'paycheck' });
    }
    const added = [...copy.changed.keys()], had = new Map(added.map(id => [id, L.store.raw(id)]));
    for (const i of new Set(use.map(e => e.doc))) {
      const { last4, methodId, debitId } = docs[i];
      if (!last4) continue;
      if (methodId !== 'none') await copy.commit([{ id: methodId, last4 }]);
      else if (!(D.settings().savingsLast4 || []).includes(last4)) await D.saveSettings({ savingsLast4: [...(D.settings().savingsLast4 || []), last4] });
      if (docs[i].kind === 'bank') {
        const change = D.methods({ archived: true }).filter(m => m.kind === 'debit' && (m.id === debitId && methodId !== 'none' ? m.accountLast4 !== last4 : m.accountLast4 === last4)).map(m => ({ id: m.id, accountLast4: m.id === debitId && methodId !== 'none' ? last4 : null }));
        if (change.length) await copy.commit(change);
      }
    }
    await L.store.write([...copy.changed.values()], { local: true });
    return {
      count: use.length,
      undo: () => L.store.commit(added.map(id => (had.get(id) && !had.get(id).deleted ? { ...had.get(id) } : { id, deleted: true, ...(copy.raw(id).rec === 'Transaction' ? { cleared: true } : {}) }))),
    };
  }

  SS.statements = { OPENING, lines, read, fixRow, removeRow, recheck, fixBalances, nameOf, accountName, accountFor, debitFor, debitCards, balanceCategory, plan, earlier, apply };
})(globalThis);
