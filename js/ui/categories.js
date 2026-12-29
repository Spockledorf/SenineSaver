(function (root) {
  'use strict';
  const SS = root.SS, { esc, icon, views, actions, openForm, confirmBox, opt, toast } = SS.ui;
  const TG = SS.model.FIXED.tithingGroup, T = SS.model.FIXED.tithing;
  const nameBox = v => `<label class="field">Name<input type="text" name="name" maxlength="100" value="${esc(v)}"></label>`;

  function categoryForm(id, groupId) {
    const L = SS.app.L, c = id ? L.store.get(id) : null, used = c && L.categoryInUse(id);
    const groups = L.groups(), ask = !c && !groupId;
    if (!c && !groups.length) return groupForm().then(g => g && categoryForm(null, g));
    return openForm({
      title: c ? 'Edit category' : 'Add category', ok: c ? 'Save' : 'Add',
      body: nameBox(c ? c.name : '') + (id === T ? '' : `<label class="field">Group<select name="groupId">${ask ? opt('', 'Pick a group', true) : ''}${groups.map(g => opt(g.id, g.name, g.id === (c ? c.groupId : groupId))).join('')}</select></label>`),
      extra: c && id !== T ? `<button type="button" class="btn danger left" data-extra="rm">${used ? 'Archive' : 'Delete'}</button>` : '',
      onSubmit: v => L.saveCategory({ id, name: v.name, groupId: v.groupId || (c && c.groupId) }),
      onExtra: async () => {
        const body = used ? 'It keeps its transactions and history, but you can’t pick it anymore. Money left in it goes back to To assign.' : 'Money assigned to it goes back to To assign.';
        if (!(await confirmBox({ title: `${used ? 'Archive' : 'Delete'} ${c.name}?`, body, ok: used ? 'Archive' : 'Delete', danger: !used }))) return false;
        await (used ? L.archiveCategory(id) : L.deleteCategory(id));
      },
    });
  }
  function groupForm(id) {
    const L = SS.app.L, g = id ? L.store.get(id) : null;
    return openForm({
      title: g ? 'Edit group' : 'Add group', ok: g ? 'Save' : 'Add', body: nameBox(g ? g.name : ''),
      extra: g && id !== TG ? '<button type="button" class="btn danger left" data-extra="rm">Delete</button>' : '',
      onSubmit: v => L.saveGroup({ id, name: v.name }), onExtra: () => L.deleteGroup(id),
    });
  }
  const mover = (id, name, i, n) => `<button type="button" class="iconbtn" data-act="reorder" data-id="${id}" data-step="-1" aria-label="Move ${esc(name)} up"${i === 0 ? ' disabled' : ''}>${icon('up')}</button><button type="button" class="iconbtn" data-act="reorder" data-id="${id}" data-step="1" aria-label="Move ${esc(name)} down"${i === n - 1 ? ' disabled' : ''}>${icon('down')}</button>`;

  views.categories = {
    title: 'Categories', icon: 'categories', more: true,
    render(L) {
      const tree = L.tree(), free = tree.filter(g => g.group.id !== TG && g.group.id), old = L.categories({ archived: true }).filter(c => c.archived), own = L.ownCategories();
      return `<div class="head"><h1>Categories</h1><span class="grow"></span><button type="button" class="btn" data-act="group-add">${icon('plus')}Add group</button></div>
        ${tree.map(({ group: g, cats }) => { const i = free.findIndex(x => x.group.id === g.id); return `<section class="sect"><div class="btnrow"><h2>${esc(g.name)}</h2>${g.id ? `<button type="button" class="btn small" data-act="group-edit" data-id="${g.id}">Edit<span class="sr"> group ${esc(g.name)}</span></button>` : ''}${i >= 0 ? mover(g.id, g.name, i, free.length) : ''}</div>
          <ul class="rows">${cats.map((c, n) => { const own = cats.filter(x => x.id !== T); return `<li><span class="grow">${esc(c.name)}${c.isGoal ? ' <span class="muted">(goal)</span>' : ''}</span>${c.id === T ? '' : mover(c.id, c.name, own.indexOf(c), own.length)}<button type="button" class="btn small" data-act="cat-edit" data-id="${c.id}">Edit<span class="sr"> ${esc(c.name)}</span></button></li>`; }).join('')}</ul>
          ${g.id ? `<button type="button" class="textbtn" data-act="cat-add" data-group="${g.id}">Add category to ${esc(g.name)}</button>` : ''}</section>`; }).join('')}
        ${old.length ? `<section class="sect"><h2>Archived</h2><ul class="rows">${old.map(c => `<li><span class="grow">${esc(c.name)}</span><button type="button" class="btn small" data-act="cat-restore" data-id="${c.id}">Restore<span class="sr"> ${esc(c.name)}</span></button></li>`).join('')}</ul></section>` : ''}
        ${own.unused.length + own.used.length ? '<section class="sect"><h2>Start over</h2><p>Remove the categories you added and keep the ones the app came with. You’ll see the list first.</p><div class="btnrow" style="margin-top:12px"><button type="button" class="btn danger" data-act="cat-reset">Remove the ones I added</button></div></section>' : ''}`;
    },
  };
  actions['cat-reset'] = async () => {
    const L = SS.app.L, { unused, used } = L.ownCategories();
    const list = (title, cats) => (cats.length ? `<p style="margin-top:12px"><strong>${title}</strong></p><ul class="rows">${cats.map(c => `<li>${esc(c.name)}</li>`).join('')}</ul>` : '');
    let done;
    if (!(await openForm({
      title: 'Remove the categories you added?', ok: 'Remove', danger: true,
      body: `${list('Deleted', unused)}${list('Archived, because they have transactions', used)}<p style="margin-top:12px">Transactions stay as they are. Money assigned to these categories goes back to To assign.</p>`,
      onSubmit: async () => { done = await L.removeOwnCategories(); },
    }))) return;
    toast(`Removed ${done.deleted + done.archived}.`, { action: 'Undo', onAction: () => done.undo().then(() => toast('They’re back.'), e => toast(SS.ui.friendly(e))) });
  };
  SS.ui.categoryForm = categoryForm;
  actions['cat-add'] = a => categoryForm(null, a.dataset.group);
  actions['cat-edit'] = a => categoryForm(a.dataset.id);
  actions['cat-restore'] = async a => { await SS.app.L.archiveCategory(a.dataset.id, false); toast('Category restored.'); };
  actions['group-add'] = () => groupForm();
  actions['group-edit'] = a => groupForm(a.dataset.id);
  actions.reorder = async a => { const { id, step } = a.dataset; await SS.app.L.reorder(id, +step); const b = SS.ui.$(`[data-act=reorder][data-id="${id}"][data-step="${step}"]:not([disabled])`); if (b) b.focus(); };
})(globalThis);
