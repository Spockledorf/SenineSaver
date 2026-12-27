(function (root) {
  'use strict';
  const SS = root.SS, { esc, icon, views, actions, state, openForm, confirmBox, opt, moneyInput, readMoney, moveDialog } = SS.ui;

  function goalForm(id) {
    const L = SS.app.L, g = id ? L.store.get(id) : null, cat = g && L.store.get(g.categoryId);
    const groups = L.groups().filter(x => x.id !== SS.model.FIXED.tithingGroup), guess = cat ? cat.groupId : (groups.find(x => /saving|goal/i.test(x.name)) || groups[0] || {}).id;
    if (!groups.length) return actions['group-add']().then(ok => ok && goalForm(id));
    return openForm({
      title: g ? 'Edit goal' : 'New goal', ok: g ? 'Save' : 'Create goal',
      body: `<label class="field">Name<input type="text" name="name" maxlength="100" value="${esc(cat ? cat.name : '')}"></label>
        <label class="field">Target${moneyInput('target', g ? g.targetCents : null)}</label>
        <label class="field">Target date (optional)<input type="date" name="targetDate" value="${esc(g ? g.targetDate || '' : '')}"></label>
        <label class="field">Group<select name="groupId">${groups.map(x => opt(x.id, x.name, x.id === guess)).join('')}</select></label>`,
      extra: g ? '<button type="button" class="btn danger left" data-extra="rm">Remove</button>' : '',
      onSubmit: v => L.saveGoal({ id, name: v.name, groupId: v.groupId, targetCents: readMoney(v.target, 'target'), targetDate: v.targetDate }),
      onExtra: async () => { if (!(await confirmBox({ title: `Remove ${cat.name}?`, body: 'Money still saved in it goes back to To assign. Its transactions stay.', ok: 'Remove goal', danger: true }))) return false; await L.removeGoal(id); },
    });
  }
  views.goals = {
    title: 'Goals', icon: 'goals', computerOnly: true,
    render(L) {
      const goals = L.goals();
      return `<div class="head"><h1>Savings goals</h1><span class="grow"></span><button type="button" class="btn primary" data-act="goal">${icon('plus')}New goal</button></div>
        ${goals.length ? goals.map(g => SS.ui.goalRow(L, g, state.month, `<div class="btnrow" style="margin-top:10px"><button type="button" class="btn small" data-act="fund" data-id="${g.id}">Add money</button><button type="button" class="btn small" data-act="goal" data-id="${g.id}">Edit</button></div>`)).join('') : '<p class="empty">A goal is a category with a target, like a trip or a new car. Money you assign to it adds up from month to month.</p>'}`;
    },
  };
  actions.goal = a => goalForm(a.dataset.id);
  actions.fund = a => { const L = SS.app.L, g = L.store.get(a.dataset.id); return moveDialog({ from: 'toassign', to: g.categoryId, title: `Add money to ${L.categoryName(g.categoryId)}` }); };
})(globalThis);
