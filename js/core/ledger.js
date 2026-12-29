/* Every change to the data goes through here, so the rules hold no matter which screen asks. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { ids, dates, money, model, cards } = SS;
  const { FIXED } = model;

  /* A rule was broken. `field` names the input to point at. */
  class RuleError extends Error { constructor(message, field) { super(message); this.field = field; } }
  const need = (ok, message, field) => { if (!ok) throw new RuleError(message, field); };
  const clean = (s, max = 200) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

  class Ledger {
    constructor(store, { today = dates.today } = {}) {
      this.store = store; this.today = today;
      this.budget = new SS.Budget(store);
      this.cardCache = new Map(); this.cardCacheKey = '';
    }

    /* ---------------- set up ---------------- */
    async ensureBuiltins() {
      await this.store.seed([
        { id: FIXED.tithingGroup, rec: 'CategoryGroup', name: 'Tithing', sortOrder: -1, archived: false, isTithing: true },
        { id: FIXED.tithing, rec: 'Category', groupId: FIXED.tithingGroup, name: 'Tithing', sortOrder: 0, isGoal: false, isTithing: true, archived: false },
      ]);
    }
    /* groups: [[name, [category, ...]], ...] */
    async addStarter(groups) {
      const recs = [];
      groups.forEach(([group, names], gi) => {
        const groupId = ids.derived('group', group.toLowerCase());
        recs.push({ id: groupId, rec: 'CategoryGroup', name: group, sortOrder: gi, archived: false });
        names.forEach((name, ci) => recs.push({ id: ids.derived('category', group.toLowerCase(), name.toLowerCase()), rec: 'Category', groupId, name, sortOrder: ci, isGoal: false, isTithing: false, archived: false }));
      });
      await this.store.seed(recs);
    }

    settings() { return { ...model.DEFAULT_SETTINGS, ...(this.store.get(FIXED.settings) || {}) }; }
    async saveSettings(patch) {
      const s = { ...this.settings(), ...patch };
      need(model.isClock(s.reminderTime), 'Enter a time for the reminder.', 'reminderTime');
      need(typeof s.tithingRatePercent === 'number' && s.tithingRatePercent >= 0 && s.tithingRatePercent <= 100, 'Enter a rate from 0 to 100.', 'tithingRatePercent');
      await this.store.commit([{ ...s, id: FIXED.settings, rec: 'Settings' }]);
    }

    /* ---------------- categories ---------------- */
    groups({ archived = false } = {}) {
      return this.store.all('CategoryGroup').filter(g => archived || !g.archived)
        .sort((a, b) => (b.id === FIXED.tithingGroup) - (a.id === FIXED.tithingGroup) || a.sortOrder - b.sortOrder || (a.name < b.name ? -1 : 1));
    }
    categories({ groupId, archived = false } = {}) {
      return this.store.all('Category').filter(c => (!groupId || c.groupId === groupId) && (archived || !c.archived))
        .sort((a, b) => a.sortOrder - b.sortOrder || (a.name < b.name ? -1 : 1));
    }
    /* Groups with their categories, for lists and pickers. Categories whose group is gone still show. */
    tree(opt) {
      const cats = this.categories(opt), seen = new Set(), out = [];
      for (const g of this.groups({ archived: true })) {
        const list = cats.filter(c => c.groupId === g.id);
        list.forEach(c => seen.add(c.id));
        if (list.length || !g.archived) out.push({ group: g, cats: list });
      }
      const rest = cats.filter(c => !seen.has(c.id));
      if (rest.length) out.push({ group: { id: '', name: 'Other', sortOrder: 1e6 }, cats: rest });
      return out;
    }
    categoryName(id) {
      const c = this.store.raw(id);
      return !c || c.rec !== 'Category' ? 'Unknown category' : c.name + (c.deleted ? ' (deleted)' : '');
    }
    async saveGroup({ id, name }) {
      name = clean(name, 100); need(name, 'Give the group a name.', 'name');
      need(!this.groups({ archived: true }).some(g => g.id !== id && g.name.toLowerCase() === name.toLowerCase()), 'There’s already a group with that name.', 'name');
      if (id) { await this.store.commit([{ id, name }]); return id; }
      const g = { id: ids.uuid(), rec: 'CategoryGroup', name, archived: false, sortOrder: 1 + Math.max(-1, ...this.groups({ archived: true }).map(x => x.sortOrder)) };
      await this.store.commit([g]);
      return g.id;
    }
    async deleteGroup(id) {
      need(id !== FIXED.tithingGroup, 'The Tithing group can’t be deleted.');
      need(!this.store.all('Category').some(c => c.groupId === id), 'Move or delete this group’s categories first.');
      await this.store.commit([{ id, deleted: true }]);
    }
    checkCategory({ id, name, groupId }) {
      need(name, 'Give the category a name.', 'name');
      const g = this.store.get(groupId);
      need(g && g.rec === 'CategoryGroup', 'Pick a group.', 'groupId');
      need((id === FIXED.tithing) === (groupId === FIXED.tithingGroup), 'Tithing stays in its own group.', 'groupId');
      const twin = this.categories({ groupId, archived: true }).find(c => c.id !== id && c.name.toLowerCase() === name.toLowerCase());
      need(!twin, twin && twin.archived ? 'That group has an archived category with this name. Restore it instead.' : 'That group already has a category with this name.', 'name');
    }
    nextSort(groupId) { return 1 + Math.max(-1, ...this.categories({ groupId, archived: true }).map(c => c.sortOrder)); }
    async saveCategory({ id, name, groupId }) {
      name = clean(name, 100);
      const prev = id && this.store.get(id);
      groupId = groupId || (prev && prev.groupId);
      this.checkCategory({ id, name, groupId });
      if (prev) { await this.store.commit([{ id, name, groupId, ...(groupId !== prev.groupId ? { sortOrder: this.nextSort(groupId) } : {}) }]); return id; }
      const c = { id: ids.uuid(), rec: 'Category', groupId, name, sortOrder: this.nextSort(groupId), isGoal: false, isTithing: false, archived: false };
      await this.store.commit([c]);
      return c.id;
    }
    /* Moves a category or group one place up or down among its neighbours. */
    async reorder(id, step) {
      const r = this.store.get(id);
      need(id !== FIXED.tithing && id !== FIXED.tithingGroup, 'Tithing stays at the top.');
      const list = r.rec === 'Category' ? this.categories({ groupId: r.groupId }) : this.groups().filter(g => g.id !== FIXED.tithingGroup);
      const i = list.findIndex(x => x.id === id), j = i + step;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      await this.store.commit(list.map((x, n) => ({ x, n })).filter(({ x, n }) => x.sortOrder !== n).map(({ x, n }) => ({ id: x.id, sortOrder: n })));
    }
    categoryInUse(id) {
      return this.store.all('Transaction').some(t => t.categoryId === id || SS.budgetLines(this.store, t).some(l => l.categoryId === id));
    }
    /* Money still in the category this month goes back to To assign, so none is stranded. */
    releaseChanges(id) {
      const month = dates.monthOf(this.today());
      const out = this.store.all('MonthAssignment').filter(a => a.categoryId === id && a.month > month && a.assignedCents).map(a => ({ id: a.id, assignedCents: 0 }));
      const c = this.budget.month(month).cats.get(id);
      if (c && c.available > 0) out.push(this.assignmentChange(month, id, c.assigned - c.auto - c.available));
      return out;
    }
    async archiveCategory(id, on = true) {
      need(id !== FIXED.tithing, 'Tithing can’t be archived.');
      await this.store.commit([...(on ? this.releaseChanges(id) : []), { id, archived: on }]);
    }
    async deleteCategory(id) {
      need(id !== FIXED.tithing, 'Tithing can’t be deleted.');
      need(!this.categoryInUse(id), 'This category has transactions, so archive it instead.');
      const gone = [...this.store.all('MonthAssignment'), ...this.store.all('Goal')].filter(r => r.categoryId === id);
      await this.store.commit([...gone.map(r => ({ id: r.id, deleted: true })), { id, deleted: true }]);
    }

    /* ---------------- assigning money ---------------- */
    assignmentChange(month, categoryId, assignedCents) {
      need(money.isCents(assignedCents), 'That amount is too large.', 'amount');
      return { id: ids.derived('assignment', month, categoryId), rec: 'MonthAssignment', month, categoryId, assignedCents };
    }
    /* The amount shown in the budget. For Tithing that includes what paychecks set aside. */
    async assign(month, categoryId, totalCents) {
      const c = this.budget.month(month).cats.get(categoryId);
      need(c, 'That category is gone.');
      await this.store.commit([this.assignmentChange(month, categoryId, totalCents - this.autoOf(month, categoryId))]);
    }
    autoOf(month, categoryId) { const c = this.budget.month(month).cats.get(categoryId); return c ? c.auto : 0; }
    /* from or to may be null, meaning To assign. Only assigned amounts change. */
    async moveMoney(month, from, to, cents) {
      need(Number.isSafeInteger(cents) && cents > 0, 'Enter an amount above $0.', 'amount');
      need(from !== to, 'Pick two different places.', 'to');
      const cats = this.budget.month(month).cats, out = [];
      for (const [id, sign] of [[from, -1], [to, 1]]) {
        if (!id) continue;
        const c = cats.get(id); need(c, 'That category is gone.');
        out.push(this.assignmentChange(month, id, c.assigned - c.auto + sign * cents));
      }
      await this.store.commit(out);
    }

    /* ---------------- payment methods ---------------- */
    methods({ archived = false } = {}) {
      return this.store.all('PaymentMethod').filter(m => archived || !m.archived).sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1));
    }
    methodInUse(id) { return this.store.all('Transaction').some(t => t.paymentMethodId === id); }
    async saveMethod({ id, name, kind, reminderDelayDays }) {
      name = clean(name, 100); need(name, 'Give it a name.', 'name');
      need(model.METHOD_KINDS.includes(kind), 'Pick what kind it is.', 'kind');
      need(!this.methods({ archived: true }).some(m => m.id !== id && m.name.toLowerCase() === name.toLowerCase()), 'You already have a payment method with that name.', 'name');
      const prev = id && this.store.get(id);
      need(!prev || prev.kind === kind || !this.methodInUse(id), 'This has transactions, so its kind can’t change. Add a new one instead.', 'kind');
      const delay = kind === 'credit' ? (reminderDelayDays ?? 2) : null;
      need(delay === null || (Number.isInteger(delay) && delay >= 0 && delay <= 60), 'Enter a whole number of days from 0 to 60.', 'reminderDelayDays');
      const m = { id: id || ids.uuid(), rec: 'PaymentMethod', name, kind, reminderDelayDays: delay, archived: prev ? !!prev.archived : false };
      await this.store.commit([m]);
      return m.id;
    }
    async archiveMethod(id, on = true) { await this.store.commit([{ id, archived: on }]); }
    async deleteMethod(id) {
      need(!this.methodInUse(id), 'This has transactions, so archive it instead.');
      await this.store.commit([{ id, deleted: true }]);
    }

    /* ---------------- credit cards ---------------- */
    card(id, { today = this.today(), ignore } = {}) {
      const key = this.store.version + '|' + today;
      if (key !== this.cardCacheKey) { this.cardCache.clear(); this.cardCacheKey = key; }
      if (ignore) return cards.cardState(this.store, this.store.get(id), today, ignore);
      let s = this.cardCache.get(id);
      if (!s) { s = cards.cardState(this.store, this.store.get(id), today); this.cardCache.set(id, s); }
      return s;
    }
    /* Every credit card's state. Archived cards only show while they still owe something. */
    cards(opt) {
      return this.methods({ archived: true }).filter(m => m.kind === 'credit').map(m => this.card(m.id, opt)).filter(s => !s.card.archived || s.owedCents);
    }
    /* {transactionId, status, paidCents, payoffTransactionIds} for a credit card purchase, otherwise null. */
    payoffStatus(tx) {
      if (tx.type !== 'expense') return null;
      const m = this.store.get(tx.paymentMethodId);
      if (!m || m.kind !== 'credit') return null;
      return this.card(m.id).purchases.find(p => p.transactionId === tx.id) || null;
    }

    /* ---------------- transactions ---------------- */
    tithingFor(cents) { return money.percentOf(cents, this.settings().tithingRatePercent); }

    /* newId and importKey come from importing a statement: an id both devices would give the same
       transaction, and the payee as the statement has it.
       input: {id?, type, date, payee, amountCents, paymentMethodId, categoryId, note, isPaycheck, tithingCents?,
         picked?: [purchase ids] for a payoff,
         split?: {items: [{description, amountCents, categoryId}], taxCents, feesCents, discountCents},
         receipt?: {store, date, subtotalCents, taxCents, totalCents, rawText, items}} */
    async saveTransaction(input) {
      const { store } = this, prev = input.id ? store.get(input.id) : null;
      need(!input.id || prev, 'That transaction was deleted.');
      const type = input.type;
      need(model.TX_TYPES.includes(type), 'Pick what kind of transaction this is.', 'type');
      need(dates.isDay(input.date), 'Enter a date.', 'date');
      need(money.isCents(input.amountCents) && input.amountCents > 0, 'Enter an amount above $0.', 'amount');
      const method = input.paymentMethodId ? store.get(input.paymentMethodId) : null;
      const spending = type === 'expense' || type === 'refund';
      if (type === 'cardPayoff') need(method && method.kind === 'credit', 'Pick the card you paid.', 'paymentMethodId');
      else if (spending) need(method, 'Pick how you paid.', 'paymentMethodId');
      else need(!input.paymentMethodId || method, 'Pick where it was paid into.', 'paymentMethodId');
      const payee = clean(input.payee) || (type === 'cardPayoff' ? `${method.name} payoff` : '');
      need(payee, type === 'income' ? 'Enter who it came from.' : 'Enter a payee.', 'payee');

      const tx = {
        id: prev ? prev.id : input.newId || ids.uuid(), rec: 'Transaction', type, date: input.date, payee, amountCents: input.amountCents,
        paymentMethodId: method ? method.id : null, note: String(input.note ?? '').trim().slice(0, 2000),
        createdAt: (prev && prev.createdAt) || new Date(store.now()).toISOString(),
        isPaycheck: null, tithingCents: null, categoryId: null, splitIds: null, covers: null, receiptId: (prev && prev.receiptId) || null,
      };
      if (input.importKey) tx.importKey = clean(input.importKey);
      const out = [tx];

      if (type === 'income') {
        tx.isPaycheck = !!input.isPaycheck;
        if (tx.isPaycheck) {
          tx.tithingCents = input.tithingCents ?? this.tithingFor(tx.amountCents);
          need(money.isCents(tx.tithingCents) && tx.tithingCents >= 0 && tx.tithingCents <= tx.amountCents, 'Tithing has to be between $0 and the paycheck’s amount.', 'tithing');
        }
      }
      if (type === 'cardPayoff') {
        const same = prev && prev.type === type && prev.paymentMethodId === tx.paymentMethodId && prev.amountCents === tx.amountCents;
        tx.covers = same && input.picked === undefined ? prev.covers : cards.cover(this.card(method.id, { ignore: tx.id }), tx.amountCents, input.picked);
      }
      if (spending) {
        const cat = id => { const c = store.get(id); return c && c.rec === 'Category'; };
        let items = null, extra = {};
        if (input.split) {
          items = input.split.items.map(i => ({ description: clean(i.description), amountCents: i.amountCents, categoryId: i.categoryId }));
          need(items.length, 'Add at least one item, or turn Split off.', 'split');
          for (const i of items) { need(money.isCents(i.amountCents), 'Enter a price for every item.', 'split'); need(cat(i.categoryId), 'Pick a category for every item.', 'split'); }
          extra = { taxCents: input.split.taxCents || 0, feesCents: input.split.feesCents || 0, discountCents: input.split.discountCents || 0 };
          for (const v of Object.values(extra)) need(money.isCents(v) && v >= 0, 'Tax, fees and discounts can’t be below $0.', 'split');
          const w = SS.split.work({ totalCents: tx.amountCents, items, ...extra });
          need(w.differenceCents === 0, `The items are ${money.fmt(Math.abs(w.differenceCents))} ${w.differenceCents > 0 ? 'short of' : 'over'} the total.`, 'split');
          for (const s of w.splits) need(s.amountCents > 0, `${this.categoryName(s.categoryId)} comes to less than $0. Move its discount to another category.`, 'split');
          if (w.splits.length === 1) tx.categoryId = w.splits[0].categoryId;
          else {
            const recs = w.splits.map(s => ({ id: ids.uuid(), rec: 'Split', transactionId: tx.id, ...s }));
            /* The list of ids on the transaction decides which splits count, so whichever version of
               it wins a sync always comes with splits that add up to its own amount. */
            tx.splitIds = recs.map(r => r.id);
            out.push(...recs);
          }
        } else {
          need(cat(input.categoryId), 'Pick a category.', 'categoryId');
          tx.categoryId = input.categoryId;
          if (input.receipt && input.receipt.items) items = input.receipt.items.map(i => ({ description: clean(i.description), amountCents: i.amountCents, categoryId: null }));
        }
        if (input.split || input.receipt) {
          const old = tx.receiptId ? store.get(tx.receiptId) : null, r = input.receipt || {};
          const receipt = {
            id: old ? old.id : ids.uuid(), rec: 'Receipt', store: payee, date: tx.date, totalCents: tx.amountCents,
            subtotalCents: r.subtotalCents ?? (old ? old.subtotalCents : null) ?? null, taxCents: r.taxCents ?? (old ? old.taxCents : null) ?? null,
            rawText: r.rawText != null ? String(r.rawText).slice(0, 50000) : old ? old.rawText : null, ...extra,
          };
          const recs = (items || []).map(i => ({ id: ids.uuid(), rec: 'ReceiptItem', receiptId: receipt.id, ...i }));
          receipt.itemIds = recs.map(x => x.id);
          if (old) for (const id of old.itemIds || []) if (store.get(id)) out.push({ id, deleted: true });
          tx.receiptId = receipt.id;
          out.push(receipt, ...recs);
        }
      } else tx.receiptId = null;
      if (prev) for (const id of prev.splitIds || []) if (store.get(id)) out.push({ id, deleted: true });
      if (prev && prev.receiptId && prev.receiptId !== tx.receiptId) out.push(...this.receiptRemoval(prev.receiptId));
      await store.commit(out);
      return store.get(tx.id);
    }
    /* Changes only the tithing set aside from a paycheck. */
    async setTithing(id, cents) {
      const t = this.store.get(id);
      need(t && t.isPaycheck, 'That paycheck was deleted.');
      need(money.isCents(cents) && cents >= 0 && cents <= t.amountCents, 'Tithing has to be between $0 and the paycheck’s amount.', 'tithing');
      await this.store.commit([{ id, tithingCents: cents }]);
    }
    receiptRemoval(id) {
      const r = this.store.get(id);
      return r ? [{ id, deleted: true }, ...(r.itemIds || []).filter(i => this.store.get(i)).map(i => ({ id: i, deleted: true }))] : [];
    }
    async deleteTransaction(id) {
      const t = this.store.get(id);
      if (!t) return;
      await this.store.commit([{ id, deleted: true }, ...(t.splitIds || []).filter(s => this.store.get(s)).map(s => ({ id: s, deleted: true })), ...(t.receiptId ? this.receiptRemoval(t.receiptId) : [])]);
    }
    receipt(tx) {
      const r = tx.receiptId ? this.store.get(tx.receiptId) : null;
      return r ? { ...r, items: (r.itemIds || []).map(i => this.store.raw(i)).filter(Boolean) } : null;
    }
    findDuplicate({ id, date, amountCents, payee }) {
      const p = clean(payee).toLowerCase();
      return this.store.all('Transaction').find(t => t.id !== id && t.date === date && t.amountCents === amountCents && t.payee.toLowerCase() === p) || null;
    }
    latest(test) {
      let best = null;
      for (const t of this.store.all('Transaction')) if (test(t) && (!best || t.date > best.date || (t.date === best.date && (t.createdAt || '') > (best.createdAt || '')))) best = t;
      return best;
    }
    suggestCategory(payee) {
      const p = clean(payee).toLowerCase();
      if (!p) return null;
      const t = this.latest(x => x.categoryId && x.payee.toLowerCase() === p && (this.store.get(x.categoryId) || { archived: true }).archived === false);
      return t ? t.categoryId : null;
    }
    lastMethodId() {
      const ok = id => { const m = this.store.get(id); return m && !m.archived; };
      let best = null;
      for (const t of this.store.all('Transaction')) if ((t.type === 'expense' || t.type === 'refund') && ok(t.paymentMethodId) && (!best || (t.createdAt || '') > (best.createdAt || ''))) best = t;
      return best ? best.paymentMethodId : null;
    }

    /* ---------------- goals ---------------- */
    goals() {
      return this.store.all('Goal').filter(g => { const c = this.store.get(g.categoryId); return c && !c.archived; })
        .sort((a, b) => (a.targetDate || '9999') < (b.targetDate || '9999') ? -1 : (a.targetDate || '9999') > (b.targetDate || '9999') ? 1 : a.id < b.id ? -1 : 1);
    }
    async saveGoal({ id, name, groupId, targetCents, targetDate }) {
      name = clean(name, 100);
      need(money.isCents(targetCents) && targetCents > 0, 'Enter a target above $0.', 'target');
      need(!targetDate || dates.isDay(targetDate), 'Enter a full date, or leave it blank.', 'targetDate');
      const prev = id ? this.store.get(id) : null;
      const catId = prev ? prev.categoryId : ids.uuid(), old = prev && this.store.get(catId);
      groupId = groupId || (old && old.groupId);
      this.checkCategory({ id: catId, name, groupId });
      const cat = { id: catId, rec: 'Category', groupId, name, isGoal: true, isTithing: false, archived: false, sortOrder: old && old.groupId === groupId ? old.sortOrder : this.nextSort(groupId) };
      const goal = { id: prev ? id : ids.uuid(), rec: 'Goal', categoryId: catId, targetCents, targetDate: targetDate || null };
      await this.store.commit([cat, goal]);
      return goal.id;
    }
    /* What's saved is what's Available in the goal's category. perMonth spreads the rest over the months left. */
    goalState(goal, month) {
      const c = this.budget.month(month).cats.get(goal.categoryId);
      const saved = c ? c.available : 0, left = Math.max(0, goal.targetCents - saved);
      const months = goal.targetDate ? dates.monthsBetween(month, dates.monthOf(goal.targetDate)) + 1 : null;
      return { goal, name: this.categoryName(goal.categoryId), saved, left, late: months !== null && months < 1 && left > 0, perMonth: months === null || !left ? null : Math.ceil(left / Math.max(1, months)) };
    }
    async removeGoal(id) {
      const g = this.store.get(id);
      if (this.categoryInUse(g.categoryId)) await this.archiveCategory(g.categoryId);
      else await this.deleteCategory(g.categoryId);
    }
  }

  SS.Ledger = Ledger; SS.RuleError = RuleError; SS.need = need; SS.clean = clean;
})(globalThis);
