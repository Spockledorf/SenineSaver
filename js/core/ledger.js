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

  const FAST = /^fast offerings?$/i;

  class Ledger {
    constructor(store, { today = dates.today } = {}) {
      this.store = store; this.today = today;
      this.budget = new SS.Budget(store);
      this.cardCache = new Map(); this.cardCacheKey = '';
    }

    /* ---------------- set up ---------------- */
    async ensureBuiltins() {
      await this.store.seed([
        { id: FIXED.tithingGroup, rec: 'CategoryGroup', name: model.CHURCH, sortOrder: -1, archived: false, isTithing: true },
        { id: FIXED.tithing, rec: 'Category', groupId: FIXED.tithingGroup, name: 'Tithing', sortOrder: 0, isGoal: false, isTithing: true, archived: false },
      ]);
    }
    /* Tithing's group has a fixed id from before it was called Church donations. */
    starterGroup(group) { return group === model.CHURCH ? FIXED.tithingGroup : ids.derived('group', group.toLowerCase()); }
    starterCategory(group, name, sortOrder) {
      return { id: ids.derived('category', group.toLowerCase(), name.toLowerCase()), rec: 'Category', groupId: this.starterGroup(group), name, sortOrder, isGoal: false, isTithing: false, archived: false };
    }
    /* groups: [[name, [category, ...]], ...] */
    async addStarter(groups) {
      const recs = [];
      groups.forEach(([group, names], gi) => {
        const groupId = this.starterGroup(group), church = groupId === FIXED.tithingGroup;
        if (!church) recs.push({ id: groupId, rec: 'CategoryGroup', name: group, sortOrder: gi, archived: false });
        names.forEach((name, ci) => recs.push(this.starterCategory(group, name, church ? ci + 1 : ci)));
      });
      /* Going back in setup and checking one that was left out before. */
      const back = recs.filter(r => (this.store.raw(r.id) || {}).deleted);
      if (back.length) await this.store.commit(back);
      /* Later starters left out here are saved as deleted, so addLaterStarters doesn't add them. */
      const picked = new Set(recs.map(r => r.id));
      await this.store.seed([...recs, ...this.laterStarters().filter(r => !picked.has(r.id)).map(r => ({ ...r, deleted: true }))]);
    }
    laterStarters() {
      return model.STARTER_LATER.map(([group, name]) => this.starterCategory(group, name, model.STARTER.find(g => g[0] === group)[1].indexOf(name) + (group === model.CHURCH ? 1 : 0)));
    }
    /* Gives a budget set up earlier the starter categories added since. Any that were renamed, archived
       or deleted stay that way, and one you already made with the same name isn't doubled. */
    async addLaterStarters() {
      const first = !this.store.raw(this.starterCategory(model.CHURCH, 'Fast offering', 1).id);
      const plain = n => n.toLowerCase().replace(/s$/, ''), names = new Set(this.categories({ archived: true }).map(c => plain(c.name)));
      await this.store.seed(this.laterStarters().filter(c => this.store.get(c.groupId) && !names.has(plain(c.name))));
      await this.churchGroup(first);
    }
    /* Tithing's group used to be called Tithing and hold nothing else. One that was never renamed gets the
       new name, along with a Church donations group made by hand. first: the first time this version runs
       here, when a Fast offering category made in another group moves in too. After that it's yours to move. */
    async churchGroup(first) {
      const g = this.store.get(FIXED.tithingGroup);
      if (!g) return;
      const rename = g.name === 'Tithing' && g.updatedAt === model.EPOCH;
      const own = rename && this.groups({ archived: true }).find(x => x.id !== g.id && x.name.toLowerCase() === model.CHURCH.toLowerCase());
      const move = this.categories({ archived: true }).filter(c => c.groupId !== g.id && !c.isGoal && ((own && c.groupId === own.id) || (first && FAST.test(c.name))));
      const taken = new Set(this.categories({ groupId: g.id, archived: true }).map(c => c.name.toLowerCase()));
      if (own && (move.some(c => taken.has(c.name.toLowerCase())) || this.categories({ groupId: own.id, archived: true }).some(c => c.isGoal))) return;
      const next = this.nextSort(g.id);
      const changes = [...(rename ? [{ id: g.id, name: model.CHURCH }] : []), ...move.filter(c => !taken.has(c.name.toLowerCase())).map((c, i) => ({ id: c.id, groupId: g.id, sortOrder: next + i })), ...(own ? [{ id: own.id, deleted: true }] : [])];
      if (changes.length) await this.store.commit(changes);
      const starter = this.starterCategory(model.CHURCH, 'Fast offering', 1);
      if (first && !this.store.raw(starter.id)) await this.store.seed([{ ...starter, deleted: true }]);      // marks that it has run
    }

    /* ---------------- church donations ---------------- */
    /* Tithing and a fast offering are usually given in one payment. The fast offering is the usual
       amount from Settings, and the rest is tithing. */
    fastCategory() {
      const live = this.categories(), id = this.starterCategory(model.CHURCH, 'Fast offering', 1).id;
      return live.find(c => c.id === id) || live.find(c => FAST.test(c.name)) || null;
    }
    fastUsual(cents) { return this.fastCategory() ? Math.min(this.settings().fastOfferingCents || 0, cents) : 0; }
    /* How much of a church payment is a fast offering. One that's exactly the tithing on something that came
       in around then, such as a tax refund, has none. incomes: [{date, amountCents}]. */
    fastIn(cents, date, incomes = this.store.all('Transaction').filter(t => t.type === 'income')) {
      const usual = this.fastUsual(Infinity), days = d => (Date.parse(date) - Date.parse(d)) / 864e5;
      if (!usual || cents < usual) return 0;
      const over = incomes.filter(i => days(i.date) >= -4 && days(i.date) <= 12).map(i => cents - this.tithingFor(i.amountCents));
      return over.some(x => Math.abs(x) <= 1) && !over.some(x => Math.abs(x - usual) <= 1) ? 0 : usual;
    }
    /* The two parts of a donation, leaving out one that's $0: [{description, amountCents, categoryId}]. */
    giftParts(cents, fast) {
      const f = this.fastCategory();
      return [[FIXED.tithing, cents - fast], [f && f.id, fast]].filter(([id, c]) => id && c > 0).map(([id, c]) => ({ description: this.categoryName(id), amountCents: c, categoryId: id }));
    }
    /* Payments that are all in Tithing but look like they have a fast offering in them. */
    unsplitGifts() {
      const usual = this.fastUsual(Infinity);
      return usual ? this.store.all('Transaction').filter(t => t.type === 'expense' && t.categoryId === FIXED.tithing && !t.splitIds && !t.receiptId && t.amountCents > usual && this.fastIn(t.amountCents, t.date)) : [];
    }
    async splitGifts() {
      const list = this.unsplitGifts(), made = [];
      need(list.length, 'There’s nothing to split.');
      const changes = list.flatMap(t => {
        const recs = this.giftParts(t.amountCents, this.fastUsual(t.amountCents)).map(p => ({ id: ids.uuid(), rec: 'Split', transactionId: t.id, categoryId: p.categoryId, amountCents: p.amountCents }));
        made.push(...recs);
        return [{ id: t.id, categoryId: null, splitIds: recs.map(r => r.id) }, ...recs];
      });
      await this.store.commit(changes);
      return { count: list.length, undo: () => this.store.commit([...list.map(t => ({ id: t.id, categoryId: FIXED.tithing, splitIds: null })), ...made.map(r => ({ id: r.id, deleted: true }))]) };
    }

    settings() { return { ...model.DEFAULT_SETTINGS, ...(this.store.get(FIXED.settings) || {}) }; }
    async saveSettings(patch) {
      const s = { ...this.settings(), ...patch };
      need(model.isClock(s.reminderTime), 'Enter a time for the reminder.', 'reminderTime');
      need(typeof s.tithingRatePercent === 'number' && s.tithingRatePercent >= 0 && s.tithingRatePercent <= 100, 'Enter a rate from 0 to 100.', 'tithingRatePercent');
      need(money.isCents(s.fastOfferingCents) && s.fastOfferingCents >= 0, 'Enter an amount like 5.00.', 'fastOfferingCents');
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
      need(id !== FIXED.tithingGroup, 'Tithing’s group can’t be deleted.');
      need(!this.store.all('Category').some(c => c.groupId === id), 'Move or delete this group’s categories first.');
      await this.store.commit([{ id, deleted: true }]);
    }
    checkCategory({ id, name, groupId }) {
      need(name, 'Give the category a name.', 'name');
      const g = this.store.get(groupId);
      need(g && g.rec === 'CategoryGroup', 'Pick a group.', 'groupId');
      need(id !== FIXED.tithing || groupId === FIXED.tithingGroup, 'Tithing stays in its own group.', 'groupId');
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
      const list = r.rec === 'Category' ? this.categories({ groupId: r.groupId }).filter(c => c.id !== FIXED.tithing) : this.groups().filter(g => g.id !== FIXED.tithingGroup);
      const i = list.findIndex(x => x.id === id), j = i + step;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      const from = r.groupId === FIXED.tithingGroup ? 1 : 0;       // Tithing is 0
      await this.store.commit(list.map((x, n) => ({ x, n: n + from })).filter(({ x, n }) => x.sortOrder !== n).map(({ x, n }) => ({ id: x.id, sortOrder: n })));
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

    /* The categories the person added: not a starter one, Tithing, a goal or Card balance. The ones
       with transactions can only be archived. */
    ownCategories() {
      const starter = new Set(model.STARTER.flatMap(([g, names]) => names.map(n => this.starterCategory(g, n, 0).id))), names = new Set(model.STARTER.flatMap(([, l]) => l.map(n => n.toLowerCase())));
      const keep = new Set([FIXED.tithing, SS.statements.balanceCategory(this).id]);
      const own = this.categories({ archived: true }).filter(c => !starter.has(c.id) && !names.has(c.name.toLowerCase()) && !keep.has(c.id) && !c.isGoal);
      return { unused: own.filter(c => !this.categoryInUse(c.id)), used: own.filter(c => !c.archived && this.categoryInUse(c.id)) };
    }
    /* Deletes or archives all of them at once, and the groups that leaves empty. Returns a way back. */
    async removeOwnCategories() {
      const { unused, used } = this.ownCategories(), gone = new Set(unused.map(c => c.id));
      need(unused.length + used.length, 'You haven’t added any categories.');
      const starter = new Set(model.STARTER.map(([g]) => ids.derived('group', g.toLowerCase())));
      const touched = new Set(unused.map(c => c.groupId)), left = new Set(this.store.all('Category').filter(c => !gone.has(c.id)).map(c => c.groupId));
      const changes = [
        ...this.store.all('MonthAssignment').filter(a => gone.has(a.categoryId)).map(a => ({ id: a.id, deleted: true })),
        ...unused.map(c => ({ id: c.id, deleted: true })),
        ...used.flatMap(c => [...this.releaseChanges(c.id), { id: c.id, archived: true }]),
        ...this.groups({ archived: true }).filter(g => touched.has(g.id) && !left.has(g.id) && !starter.has(g.id) && g.id !== FIXED.tithingGroup).map(g => ({ id: g.id, deleted: true })),
      ];
      const had = changes.map(c => this.store.raw(c.id) || { id: c.id, deleted: true });
      await this.store.commit(changes);
      return { deleted: unused.length, archived: used.length, undo: () => this.store.commit(had.map(r => ({ ...r }))) };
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
    /* What's usually spent in a category in a month, to the next dollar, from the six months before. For
       one used nearly every month that's the middle month, so one odd month doesn't change it. */
    usualSpending(categoryId, month) {
      this.budget.refresh();
      const list = [];
      for (let i = 1, m = dates.addMonths(month, -1); i <= 6 && this.budget.first && m >= this.budget.first; i++, m = dates.addMonths(m, -1)) list.push((this.budget.month(m).cats.get(categoryId) || { spent: 0 }).spent);
      if (!list.length) return 0;
      const s = [...list].sort((a, b) => a - b), n = s.length, mid = (s[Math.floor((n - 1) / 2)] + s[Math.floor(n / 2)]) / 2;
      const cents = list.filter(x => x > 0).length >= n * 0.8 ? mid : list.reduce((a, b) => a + b, 0) / n;
      return Math.max(0, Math.ceil(cents / 100) * 100);
    }
    /* A month's categories with ideas for what to assign. Tithing is left out: paychecks set it aside. */
    fillRows(month) {
      const now = this.budget.month(month).cats, before = this.budget.month(dates.addMonths(month, -1)).cats, balance = SS.statements.balanceCategory(this).id;
      const of = (cats, id) => (cats.get(id) || { assigned: 0 }).assigned;
      return this.tree().flatMap(g => g.cats).filter(c => c.id !== FIXED.tithing && c.id !== balance)
        .map(c => ({ id: c.id, name: c.name, now: of(now, c.id), last: of(before, c.id), usual: c.isGoal ? 0 : this.usualSpending(c.id, month) }));
    }
    /* amounts: Map(category id -> cents). Saves them together and returns a way back. */
    async assignAll(month, amounts) {
      const changes = [...amounts].filter(([id, c]) => c !== (this.budget.month(month).cats.get(id) || { assigned: 0 }).assigned).map(([id, c]) => this.assignmentChange(month, id, c - this.autoOf(month, id)));
      const had = changes.map(c => this.store.get(c.id) || { id: c.id, deleted: true });
      if (changes.length) await this.store.commit(changes);
      return { count: changes.length, undo: () => this.store.commit(had.map(r => ({ ...r }))) };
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
      if ((store.raw(tx.id) || {}).cleared) tx.cleared = null;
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
    /* Deletes every transaction and receipt. Marking them cleared lets the same statements be imported
       again, and so does marking the ones deleted earlier. assigned: also takes back all money assigned. */
    clearable() { return this.store.snapshot().filter(r => r.rec === 'Transaction' && !(r.deleted && r.cleared)); }
    async clearTransactions({ assigned = false } = {}) {
      const txs = this.clearable();
      need(txs.length, 'There are no transactions to clear.');
      const gone = [...txs, ...['Split', 'Receipt', 'ReceiptItem', ...(assigned ? ['MonthAssignment'] : [])].flatMap(k => this.store.all(k))];
      await this.store.commit(gone.map(r => ({ id: r.id, deleted: true, ...(r.rec === 'Transaction' ? { cleared: true } : {}) })));
      return { count: txs.filter(t => !t.deleted).length, undo: () => this.store.commit(gone.map(r => ({ ...r, ...(r.rec === 'Transaction' ? { cleared: null } : {}) }))) };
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
      const p = clean(payee).toLowerCase(), rule = this.ruleFor(payee);
      if (!p) return null;
      if (rule) return rule;
      const t = this.latest(x => x.categoryId && x.payee.toLowerCase() === p && (this.store.get(x.categoryId) || { archived: true }).archived === false);
      return t ? t.categoryId : null;
    }
    /* The category a payee always goes in. It's kept on the category (payees), so it goes away with it. */
    ruleFor(payee) {
      const p = clean(payee).toLowerCase(), c = p && this.categories().find(x => (x.payees || []).includes(p));
      return c ? c.id : null;
    }
    /* Everyone paid, biggest first: {key, payee, count, cents, cats: Map(category id -> purchases), splits, rule}. */
    payees() {
      const by = new Map(), rules = new Map(this.categories().flatMap(c => (c.payees || []).map(p => [p, c.id])));
      for (const t of this.store.all('Transaction')) {
        if (t.type !== 'expense' && t.type !== 'refund') continue;
        const key = t.payee.toLowerCase();
        let p = by.get(key);
        if (!p) by.set(key, p = { key, payee: t.payee, at: '', count: 0, cents: 0, cats: new Map(), splits: 0, rule: rules.get(key) || null });
        if (t.date >= p.at) { p.at = t.date; p.payee = t.payee; }
        p.count++; p.cents += t.type === 'refund' ? -t.amountCents : t.amountCents;
        if (t.splitIds) p.splits++; else p.cats.set(t.categoryId, (p.cats.get(t.categoryId) || 0) + 1);
      }
      return [...by.values()].sort((a, b) => b.cents - a.cents || (a.key < b.key ? -1 : 1));
    }
    /* A payee's purchases and refunds that would change category. Split ones are left alone. */
    movable(payee, categoryId) {
      const p = clean(payee).toLowerCase();
      return !categoryId ? [] : this.store.all('Transaction').filter(t => (t.type === 'expense' || t.type === 'refund') && !t.splitIds && t.categoryId !== categoryId && t.payee.toLowerCase() === p);
    }
    /* always: use the category for this payee from now on. move: put what's already there in it too. */
    async setPayee(payee, { categoryId, always, move }) {
      const p = clean(payee).toLowerCase(), c = categoryId && this.store.get(categoryId);
      need(p, 'Pick a payee.');
      need((!always && !move) || (c && c.rec === 'Category' && !c.archived), 'Pick a category.', 'categoryId');
      const changes = [];
      for (const x of this.store.all('Category')) {
        const has = (x.payees || []).includes(p), want = always && x.id === categoryId;
        if (has !== !!want) changes.push({ id: x.id, payees: want ? [...(x.payees || []), p] : x.payees.filter(y => y !== p) });
      }
      const list = move ? this.movable(p, categoryId) : [];
      changes.push(...list.map(t => ({ id: t.id, categoryId })));
      const had = changes.map(x => this.store.raw(x.id));
      if (changes.length) await this.store.commit(changes);
      return { moved: list.length, undo: () => this.store.commit(had.map(r => (r.rec === 'Category' ? { payees: null, ...r } : { ...r }))) };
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
