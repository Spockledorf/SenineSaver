(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { model } = SS;

  const make = store => ({ app: 'seninesaver-backup', v: 1, exportedAt: new Date(store.now()).toISOString(), records: store.snapshot() });

  function read(text) {
    let b; try { b = JSON.parse(text); } catch (e) { throw new SS.BadData('That file isn’t a Senine Saver backup.'); }
    if (!b || b.app !== 'seninesaver-backup' || !Array.isArray(b.records)) throw new SS.BadData('That file isn’t a Senine Saver backup.');
    if (b.v !== 1) throw new SS.BadData('That backup was made by a newer version of Senine Saver. Update this app first.');
    for (const r of b.records) { const p = model.problem(r); if (p) throw new SS.BadData(`That backup is damaged (${p}), so nothing was changed.`); }
    return b;
  }
  /* combine: keep the newer copy of each record. This is also how a clean install restores. */
  const combine = (store, backup) => store.merge(backup.records, { local: true });
  /* replace: put everything back as it was in the backup. The result is saved as new edits, so it
     also wins on synced devices. */
  async function replace(store, backup) {
    const keep = new Set(backup.records.map(r => r.id)), out = [];
    for (const r of store.snapshot()) if (!r.deleted && !keep.has(r.id)) out.push({ id: r.id, deleted: true });
    for (const r of backup.records) { const cur = store.raw(r.id); if (!cur || cur.updatedAt !== r.updatedAt || cur.deviceId !== r.deviceId) out.push(r); }
    await store.commit(out);
  }

  SS.backup = { make, read, combine, replace };
})(globalThis);
