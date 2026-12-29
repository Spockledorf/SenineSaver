/* All records live in memory and are written to IndexedDB as they change. Timecard keeps everything
   in localStorage, which holds about 5 MB; several years of receipts would outgrow that. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { model } = SS;

  /* ---------------- where records are kept ---------------- */
  class MemoryDB {
    constructor() { this.records = new Map(); this.kv = new Map(); }
    async load() { return [...this.records.values()].map(r => structuredClone(r)); }
    async put(list) { for (const r of list) this.records.set(r.id, structuredClone(r)); }
    async get(k) { const v = this.kv.get(k); return v === undefined ? undefined : structuredClone(v); }
    async set(k, v) { if (v === undefined) this.kv.delete(k); else this.kv.set(k, structuredClone(v)); }
    async clear() { this.records.clear(); this.kv.clear(); }
  }

  const done = tx => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error || new Error('Storage failed')); });
  const value = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
  class IndexedDB {
    static open(name = 'seninesaver') {
      return new Promise((ok, no) => {
        const req = root.indexedDB.open(name, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore('records', { keyPath: 'id' }); req.result.createObjectStore('kv'); };
        req.onsuccess = () => { const s = new IndexedDB(); s.db = req.result; ok(s); };
        req.onerror = () => no(req.error);
      });
    }
    load() { return value(this.db.transaction('records').objectStore('records').getAll()); }
    /* One database transaction, so a purchase and its splits are saved together or not at all. */
    put(list) { const tx = this.db.transaction('records', 'readwrite'); for (const r of list) tx.objectStore('records').put(r); return done(tx); }
    get(k) { return value(this.db.transaction('kv').objectStore('kv').get(k)); }
    set(k, v) { const tx = this.db.transaction('kv', 'readwrite'); if (v === undefined) tx.objectStore('kv').delete(k); else tx.objectStore('kv').put(v, k); return done(tx); }
    clear() { const tx = this.db.transaction(['records', 'kv'], 'readwrite'); tx.objectStore('records').clear(); tx.objectStore('kv').clear(); return done(tx); }
  }

  /* ---------------- the store ---------------- */
  class Store {
    constructor(db, { now = () => Date.now() } = {}) {
      this.db = db; this.now = now;
      this.byId = new Map();
      this.version = 0;             // goes up with every change, so computed numbers know when to refresh
      this.listeners = new Set();
      this.lists = new Map();
    }
    async open() {
      this.deviceId = await this.db.get('deviceId');
      if (!this.deviceId) { this.deviceId = SS.ids.uuid(); await this.db.set('deviceId', this.deviceId); }
      for (const r of await this.db.load()) this.byId.set(r.id, r);
      this.touch();
      return this;
    }
    /* A copy in memory to try changes on. What changed is kept in .changed. */
    fork() {
      const s = new Store(new MemoryDB(), { now: this.now });
      s.deviceId = this.deviceId; s.byId = new Map(this.byId); s.changed = new Map();
      s.on(info => { for (const r of info.records) s.changed.set(r.id, r); });
      s.touch();
      return s;
    }
    touch() { this.version++; this.lists.clear(); }
    on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    emit(info) { for (const fn of this.listeners) fn(info); }

    raw(id) { return this.byId.get(id) || null; }
    get(id) { const r = this.byId.get(id); return r && !r.deleted ? r : null; }
    all(rec) {
      let l = this.lists.get(rec);
      if (!l) { l = [...this.byId.values()].filter(r => r.rec === rec && !r.deleted); this.lists.set(rec, l); }
      return l;
    }
    snapshot() { return [...this.byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1)); }

    /* Saves edits made on this device. A new edit is always stamped later than the copy it
       replaces, even if another device's clock is ahead of this one. */
    async commit(changes) {
      const now = this.now();
      const list = changes.map(c => {
        const prev = this.byId.get(c.id);
        const at = Math.max(now, prev ? Date.parse(prev.updatedAt) + 1 : 0);
        return { ...prev, deleted: false, ...c, updatedAt: new Date(at).toISOString(), deviceId: this.deviceId };
      });
      await this.write(list, { local: true });
    }
    /* Adds built-in records that nobody has edited. Skips any that exist already. */
    async seed(records) {
      const list = records.filter(r => !this.byId.has(r.id)).map(r => ({ deleted: false, ...r, updatedAt: model.EPOCH, deviceId: '' }));
      if (list.length) await this.write(list, { local: true });
    }
    async write(list, info) {
      for (const r of list) { const p = model.problem(r); if (p) throw new Error('Refused to save a bad record. ' + p); }
      await this.db.put(list);
      for (const r of list) this.byId.set(r.id, r);
      this.touch();
      this.emit({ ...info, records: list });
    }
    /* Merges records from another device or a backup. Returns how many were taken. */
    async merge(records, info = { local: false }) {
      const take = new Map();
      for (const r of records) {
        const p = model.problem(r);
        if (p) throw new SS.BadData('That data has a record this app can’t read (' + p + ').');
        if (model.newer(r, take.get(r.id) || this.byId.get(r.id))) take.set(r.id, r);
      }
      if (take.size) await this.write([...take.values()], info);
      return take.size;
    }
    /* Another tab of the app saved these; they're already in the database. */
    absorb(records) {
      let n = 0;
      for (const r of records) if (model.newer(r, this.byId.get(r.id))) { this.byId.set(r.id, r); n++; }
      if (n) { this.touch(); this.emit({ local: false, records, tab: true }); }
    }
  }

  SS.BadData = class BadData extends Error {};
  SS.Store = Store; SS.MemoryDB = MemoryDB; SS.IndexedDB = IndexedDB;
})(globalThis);
