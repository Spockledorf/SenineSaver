/* Sync between devices through one secret GitHub gist, as Timecard does it, with two differences:
   the file is always encrypted, and records merge by their own edit times instead of against a copy
   of the last sync. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const { crypt } = SS;
  const FILE = 'senine-saver-sync.json';
  const DEBOUNCE_MS = 3000;

  class SyncError extends Error { constructor(message, code) { super(message); this.code = code; } }

  /* ---------------- where the token and key are kept ---------------- */
  /* Browser: the token is saved locked with the passphrase's key. The key itself is only saved if the
     user asks this device to remember it, and then in a form scripts can use but not read out. */
  class BrowserSecrets {
    constructor(kv) { this.kv = kv; this.extractable = false; }
    async save({ token, key, remember }) {
      await this.kv.set('syncToken', await crypt.sealText(token, key));
      await this.kv.set('syncKey', remember ? key : undefined);
    }
    async load() {
      const key = await this.kv.get('syncKey'), box = await this.kv.get('syncToken');
      return key && box ? { key, token: await crypt.openText(box, key) } : null;
    }
    async unlock(key) { return crypt.openText(await this.kv.get('syncToken'), key); }
    async remembered() { return !!(await this.kv.get('syncKey')); }
    async clear() { await this.kv.set('syncToken', undefined); await this.kv.set('syncKey', undefined); }
  }
  /* Android: both sit in the phone's secure storage (SecretsPlugin.java). */
  class PhoneSecrets {
    constructor(plugin) { this.plugin = plugin; this.extractable = true; }
    async save({ token, key }) {
      await this.plugin.set({ key: 'sync-token', value: token });
      await this.plugin.set({ key: 'sync-key', value: await crypt.exportKey(key) });
    }
    async load() {
      const token = (await this.plugin.get({ key: 'sync-token' })).value, raw = (await this.plugin.get({ key: 'sync-key' })).value;
      return token && raw ? { token, key: await crypt.importKey(raw) } : null;
    }
    async unlock() { throw new SyncError('Turn sync off and connect this phone again.', 'secrets'); }
    async remembered() { return true; }
    async clear() { await this.plugin.remove({ key: 'sync-token' }); await this.plugin.remove({ key: 'sync-key' }); }
  }

  /* ---------------- sync ---------------- */
  class Sync {
    constructor({ store, secrets, api = 'https://api.github.com', fetch = root.fetch.bind(root), onState = () => {} }) {
      Object.assign(this, { store, kv: store.db, secrets, api, fetch, onState });
      this.cfg = null; this.token = null; this.key = null;
      this.state = 'off'; this.message = '';
      store.on(info => { if (info.local) this.schedule(DEBOUNCE_MS); });
    }
    set(state, message = '') { this.state = state; this.message = message; this.onState(this); }
    get on() { return !!this.cfg; }
    get lastSync() { return this.cfg && this.cfg.at; }

    async start() {
      this.cfg = (await this.kv.get('sync')) || null;
      if (!this.cfg) return this.set('off');
      let s = null;
      try { s = await this.secrets.load(); } catch (e) { return this.set('locked', e.message); }
      if (!s) return this.set('locked');
      this.token = s.token; this.key = s.key;
      return this.now();
    }

    /* ---------------- GitHub ---------------- */
    async request(token, path, { method = 'GET', body, etag } = {}) {
      let r;
      try {
        r = await this.fetch(this.api + path, {
          method, cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(etag ? { 'If-None-Match': etag } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (e) { throw new SyncError('Can’t reach GitHub right now.', 'offline'); }
      if (r.ok || (etag && r.status === 304)) return r;
      if (r.status === 429 || (r.status === 403 && (r.headers.get('retry-after') || r.headers.get('x-ratelimit-remaining') === '0'))) throw new SyncError('GitHub asked this app to slow down. It will try again later.', 'busy');
      if (r.status === 401 || r.status === 403) throw new SyncError('GitHub didn’t accept the token. It may have expired or been copied incompletely.', 'auth');
      if (r.status === 404) throw new SyncError('GitHub can’t find the synced file.', 'gone');
      throw new SyncError(`GitHub had a problem (${r.status}). It will try again.`, 'server');
    }
    async findGist(token) {
      const hits = [];
      for (let page = 1; page <= 30; page++) {
        const r = await this.request(token, `/gists?per_page=100&page=${page}`);
        if (page === 1) {
          const scopes = r.headers.get('x-oauth-scopes');     // only sent for classic tokens
          const extra = (scopes || '').split(',').map(s => s.trim()).filter(s => s && s !== 'gist');
          if (extra.length) throw new SyncError(`That token can do more than reach gists (${extra.join(', ')}). Make one with only the “gist” box checked.`, 'scope');
        }
        const list = await r.json();
        hits.push(...list.filter(g => g.files && g.files[FILE]));
        if (list.length < 100) break;
      }
      /* If two devices ever each made one, every device settles on the older. */
      hits.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1));
      return hits.length ? hits[0].id : null;
    }
    static versionOf(g) { return (g.history && g.history[0] && g.history[0].version) || g.updated_at; }
    async readVersion(token, id) { return Sync.versionOf(await (await this.request(token, '/gists/' + id)).json()); }
    async readGist(token, id) {
      const res = await this.request(token, '/gists/' + id), etag = res.headers.get('etag'), g = await res.json();
      const f = g.files && g.files[FILE];
      if (!f) return { version: Sync.versionOf(g), file: null };
      let text = f.content;
      if (f.truncated) {
        /* Over 1 MB the API cuts the text short. The full file is on another host that takes no token. */
        let r; try { r = await this.fetch(f.raw_url, { cache: 'no-store' }); } catch (e) { throw new SyncError('Can’t reach GitHub right now.', 'offline'); }
        if (!r.ok) throw new SyncError(`GitHub had a problem (${r.status}). It will try again.`, 'server');
        text = await r.text();
      }
      let file; try { file = JSON.parse(text); } catch (e) { throw new SS.BadData('The synced file is damaged, so nothing was changed.'); }
      return { version: Sync.versionOf(g), file: crypt.checkHeader(file), etag };
    }

    /* ---------------- turning sync on ---------------- */
    /* Checks a token and looks for a synced file. Returns {token, gistId, file}. */
    async look(token) {
      token = token.trim();
      if (!token) throw new SyncError('Paste your GitHub token.', 'auth');
      const gistId = await this.findGist(token);
      return { token, gistId, file: gistId ? (await this.readGist(token, gistId)).file : null };
    }
    /* found: what look() returned. replace: the old passphrase is lost, so start the synced file over. */
    async connect({ found, passphrase, remember = false, replace = false }) {
      const fresh = replace || !found.file;
      const kdf = fresh ? crypt.newKdf() : found.file.kdf;
      const key = await crypt.deriveKey(passphrase, kdf, this.secrets.extractable);
      if (!fresh) await this.store.merge(await this.unpack(found.file, key));
      await this.secrets.save({ token: found.token, key, remember });
      this.token = found.token; this.key = key;
      this.cfg = { gistId: found.gistId, kdf, at: null };
      await this.kv.set('sync', this.cfg);
      await this.now({ overwrite: replace });
      if (this.state !== 'ok') throw new SyncError(this.message || 'Sync is on, but the first sync didn’t finish. It will try again.', 'later');
    }
    async stop() {
      clearTimeout(this.timer);
      if (this.running) await this.running;
      await this.secrets.clear(); await this.kv.set('sync', undefined);
      this.cfg = this.token = this.key = null;
      this.set('off');
    }
    /* Browser only: open the saved token with the passphrase after a restart. */
    async unlock(passphrase, remember) {
      const key = await crypt.deriveKey(passphrase, this.cfg.kdf, this.secrets.extractable);
      this.token = await this.secrets.unlock(key); this.key = key;
      if (remember) await this.secrets.save({ token: this.token, key, remember });
      return this.now();
    }
    /* The passphrase was changed on another device. */
    async enterNew(passphrase) {
      const { file } = await this.readGist(this.token, this.cfg.gistId);
      const key = await crypt.deriveKey(passphrase, file.kdf, this.secrets.extractable);
      await this.store.merge(await this.unpack(file, key));
      await this.rekey(key, file.kdf);
      return this.now();
    }
    async rekey(key, kdf) {
      await this.secrets.save({ token: this.token, key, remember: await this.secrets.remembered() });
      this.key = key; this.cfg = { ...this.cfg, kdf };
      await this.kv.set('sync', this.cfg);
    }
    async changePassphrase(passphrase) {
      await this.now();
      if (this.state !== 'ok') throw new SyncError(this.message || 'Sync has to be working before you change the passphrase.', 'later');
      const kdf = crypt.newKdf(), key = await crypt.deriveKey(passphrase, kdf, this.secrets.extractable);
      await this.upload(key, kdf);
      await this.rekey(key, kdf);
      this.set('ok');
    }

    /* ---------------- the cycle ---------------- */
    schedule(ms = DEBOUNCE_MS) {
      if (!this.cfg || !this.key) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.now(), ms);
      if (this.timer.unref) this.timer.unref();
    }
    now(opt = {}) {
      if (!this.cfg) return Promise.resolve();
      if (!this.key) { this.set('locked'); return Promise.resolve(); }
      clearTimeout(this.timer);
      if (this.running) { this.again = true; return this.running; }
      this.running = this.cycle(opt).then(
        ok => { if (ok) this.set('ok'); },
        e => {
          if (!(e instanceof SyncError) && !(e instanceof SS.BadData) && !(e instanceof SS.WrongPassphrase)) console.error(e);
          this.set(e.code === 'offline' ? 'offline' : e.code === 'auth' ? 'auth' : 'error', e instanceof SS.WrongPassphrase ? 'The synced file is damaged, so nothing was changed.' : e.message);
        },
      ).finally(() => { this.running = null; if (this.again) { this.again = false; this.schedule(300); } });
      return this.running;
    }
    /* Run every so often while the app is open, to pick up what other devices changed. GitHub answers
       "not modified" without sending the file again, so this costs next to nothing when nothing did. */
    async check() {
      if (!this.cfg || !this.key || this.running || this.state === 'auth' || this.state === 'needs-passphrase') return;
      if (this.state === 'ok' && this.etag && this.cfg.gistId) {
        const { etag, cfg } = this;
        let r = null;
        try { r = await this.request(this.token, '/gists/' + cfg.gistId, { etag }); } catch (e) { /* the full sync below says what's wrong */ }
        if (this.cfg !== cfg || this.running) return;       // turned off, or a sync ran meanwhile
        if (r && r.status === 304) {
          this.cfg = { ...cfg, at: this.store.now() };
          await this.kv.set('sync', this.cfg);
          return this.onState(this);
        }
      }
      return this.now();
    }
    async unpack(file, key) {
      const data = await crypt.open(file, key);
      if (!data || !Array.isArray(data.records)) throw new SS.BadData('The synced file is damaged, so nothing was changed.');
      return data.records;
    }
    static same(a, b) {
      if (a.length !== b.length) return false;
      const m = new Map(a.map(r => [r.id, r]));
      return b.every(r => { const x = m.get(r.id); return x && x.updatedAt === r.updatedAt && x.deviceId === r.deviceId; });
    }

    /* Download, decrypt, merge, encrypt, upload. Before uploading, look again: if another device
       got in since the download, start over so its changes aren't lost. */
    async cycle({ overwrite = false } = {}) {
      this.set('syncing');
      this.etag = null;
      for (let tries = 0; tries < 6; tries++) {
        if (!this.cfg.gistId) this.cfg.gistId = await this.findGist(this.token);
        let got = null;
        if (this.cfg.gistId) {
          try { got = await (overwrite ? this.readVersion(this.token, this.cfg.gistId).then(version => ({ version, file: null })) : this.readGist(this.token, this.cfg.gistId)); }
          catch (e) {
            if (e.code !== 'gone') throw e;
            this.cfg.gistId = null;              // it was deleted on GitHub: look again, then make a new one
            continue;
          }
        }
        let remote = null;
        if (got && got.file) {
          if (!crypt.sameKdf(got.file.kdf, this.cfg.kdf)) { this.set('needs-passphrase', 'The passphrase was changed on another device. Enter the new one to keep syncing.'); return false; }
          remote = await this.unpack(got.file, this.key);
          await this.store.merge(remote);
        }
        if (remote && Sync.same(remote, this.store.snapshot())) this.etag = got.etag;
        else {
          const body = await this.pack(this.key, this.cfg.kdf);
          if (got) {
            if ((await this.readVersion(this.token, this.cfg.gistId)) !== got.version) continue;
            await this.request(this.token, '/gists/' + this.cfg.gistId, { method: 'PATCH', body });
          } else {
            const r = await this.request(this.token, '/gists', { method: 'POST', body: { description: 'Senine Saver sync (encrypted; managed by the app)', public: false, ...body } });
            this.cfg.gistId = (await r.json()).id;
          }
        }
        this.cfg = { ...this.cfg, at: this.store.now() };
        await this.kv.set('sync', this.cfg);
        return true;
      }
      throw new SyncError('Another device keeps changing the synced file. It will try again.', 'busy');
    }
    async pack(key, kdf) { return { files: { [FILE]: { content: JSON.stringify(await crypt.seal({ records: this.store.snapshot() }, key, kdf)) } } }; }
    async upload(key, kdf) { await this.request(this.token, '/gists/' + this.cfg.gistId, { method: 'PATCH', body: await this.pack(key, kdf) }); }
  }

  SS.Sync = Sync; SS.SyncError = SyncError; SS.BrowserSecrets = BrowserSecrets; SS.PhoneSecrets = PhoneSecrets;
  SS.SYNC_FILE = FILE;
})(globalThis);
