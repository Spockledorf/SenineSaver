(function (root) {
  'use strict';
  const SS = root.SS, { need } = SS, { $, esc, views, actions, openForm, confirmBox, toast, state } = SS.ui;
  const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=Senine%20Saver%20sync';
  const MIN = 10;
  const here = () => (SS.native.on ? 'this phone' : 'this device');
  const pass = (name, label, auto) => `<label class="field">${label}<input type="password" name="${name}" autocomplete="${auto}"></label>`;
  const remember = () => (SS.native.on ? '' : `<label class="check"><input type="checkbox" name="remember"><span>Remember on this device, so it syncs without asking</span></label><p class="hint">Leave this off if you share this device with people who shouldn’t see your budget.</p>`);
  const hintText = () => { const h = SS.app.L.settings().passphraseHint; return h ? `<p class="hint">Your hint: ${esc(h)}</p>` : ''; };

  function checkNew(v) {
    need((v.pass || '').length >= MIN, `Use at least ${MIN} characters. Four or more unrelated words work well.`, 'pass');
    need(v.pass === v.again, 'The two passphrases don’t match.', 'again');
    need(!v.hint || !v.hint.toLowerCase().includes(v.pass.toLowerCase()), 'The hint can’t contain the passphrase.', 'hint');
  }
  const newPass = () => `${pass('pass', 'New passphrase', 'new-password')}${pass('again', 'Type it again', 'new-password')}
    <label class="field">Hint (optional)<input type="text" name="hint" maxlength="200"></label>
    <p class="hint"><strong>There’s no way to recover this passphrase.</strong> Without it the synced copy can’t be read, by you or anyone else. What’s saved on each device isn’t affected.</p>`;

  /* ---------------- sync ---------------- */
  /* Two steps: the token, then a passphrase (a new one, or the one the synced data already has). */
  async function connect() {
    const S = SS.app.sync;
    const found = await openForm({
      title: 'Connect to GitHub', ok: 'Continue',
      body: `<ol class="steps"><li><a href="${TOKEN_URL}" target="_blank" rel="noopener">Make a GitHub token</a>. Leave only the “gist” box checked.</li><li>Copy it, then paste it here. Use the same GitHub account on all your devices.</li></ol>${pass('token', 'GitHub token', 'off')}`,
      onSubmit: v => S.look(v.token),
    });
    if (!found) return false;
    if (found.file) {
      const how = await openForm({
        title: 'Enter your passphrase', ok: 'Connect', body: `<p>Your synced data was found. Enter the passphrase you use on your other devices.</p>${pass('pass', 'Passphrase', 'current-password')}${hintText()}${remember()}`,
        extra: '<button type="button" class="textbtn left" data-extra="forgot">Forgot it?</button>', onExtra: () => 'forgot',
        onSubmit: async v => { need(v.pass, 'Enter the passphrase.', 'pass'); await finish(() => S.connect({ found, passphrase: v.pass, remember: !!v.remember })); },
      });
      if (how !== 'forgot') return !!how;
      if (!SS.app.isSetUp()) { toast('Start over from a device that still has your data.'); return false; }
      if (!(await confirmBox({ title: 'Replace the synced copy?', body: `The synced copy can’t be opened without its passphrase. You can replace it with what’s on ${here()} and choose a new passphrase. Anything that was only in the synced copy is lost.`, ok: 'Replace it', danger: true }))) return false;
    }
    return !!(await openForm({
      title: 'Choose a passphrase', ok: 'Turn on sync', body: `<p>Your data is locked with this before it leaves ${here()}. Your other devices will ask for it.</p>${newPass()}${remember()}`,
      onSubmit: async v => { checkNew(v); await finish(() => S.connect({ found, passphrase: v.pass, remember: !!v.remember, replace: !!found.file })); await SS.app.L.saveSettings({ passphraseHint: SS.clean(v.hint) }); },
    }));
  }
  /* Sync turned on but GitHub hiccuped: that's a message, not a failure. */
  async function finish(fn) { try { await fn(); toast('Sync is on.'); } catch (e) { if (e.code !== 'later') throw e; toast(e.message); } }

  const unlock = () => openForm({
    title: 'Unlock sync', ok: 'Unlock', body: `${pass('pass', 'Passphrase', 'current-password')}${hintText()}${remember()}<p class="hint">If you changed it on another device, enter the old one here first. If you’ve lost it, turn sync off in Settings and connect again.</p>`,
    onSubmit: v => { need(v.pass, 'Enter the passphrase.', 'pass'); return SS.app.sync.unlock(v.pass, !!v.remember); },
  });
  const enterNew = () => openForm({
    title: 'Enter the new passphrase', ok: 'Continue', body: `<p>The passphrase was changed on another device.</p>${pass('pass', 'New passphrase', 'current-password')}`,
    onSubmit: v => { need(v.pass, 'Enter the passphrase.', 'pass'); return SS.app.sync.enterNew(v.pass); },
  });

  function when(ms) {
    const d = new Date(ms), day = SS.dates.ofDate(d);
    return `${day === SS.dates.today() ? '' : SS.dates.dayShort(day) + ', '}${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  }
  function syncText(S) {
    const last = S.lastSync ? ` Last synced ${when(S.lastSync)}.` : '';
    switch (S.state) {
      case 'off': return 'Sync is off.';
      case 'syncing': return 'Syncing…';
      case 'ok': return `Up to date.${last}`;
      case 'locked': return `Sync needs your passphrase.${last}`;
      case 'offline': return `Can’t reach GitHub. Changes are saved here and will sync later.${last}`;
      default: return S.message + last;
    }
  }
  function syncBanner() {
    const S = SS.app.sync;
    if (S.state === 'locked') return `<div class="banner"><span>Enter your passphrase to sync with your other devices.</span><button type="button" class="btn small" data-act="sync-unlock">Unlock sync</button></div>`;
    if (S.state === 'needs-passphrase') return `<div class="banner"><span>${esc(S.message)}</span><button type="button" class="btn small" data-act="sync-new">Enter passphrase</button></div>`;
    if (S.state === 'auth') return `<div class="banner"><span>${esc(S.message)} Turn sync off, then connect again with a new token.</span><a href="#settings">Open Settings</a></div>`;
    return '';
  }

  /* ---------------- colors ---------------- */
  function lookSection() {
    const k = SS.look.get(), pick = (key, label, list, now) => `<label class="field">${label}<select data-look="${key}">${list.map(([v, l]) => SS.ui.opt(v, l, v === now)).join('')}</select></label>`;
    return `<section class="set"><h2>Colors</h2><p class="hint">Kept on ${here()} only. Your other devices can look different.</p>
        ${pick('mode', 'Light or dark', [['', `Match ${here()}`], ['light', 'Light'], ['dark', 'Dark']], k.mode)}
        ${pick('theme', 'Color theme', SS.look.themes(), k.theme)}
        <label class="field" for="look-accent">Accent color</label>
        <div class="btnrow" style="margin-top:6px"><input type="color" id="look-accent" data-look="accent" value="${k.accent}"><button type="button" class="btn" data-act="look-accent"${k.own ? '' : ' hidden'}>Use the theme’s own</button></div>
        <p class="hint" id="look-note" role="status">${esc(k.note)}</p></section>`;
  }
  /* Updates the boxes in place, so an open color picker isn't taken away. */
  function fillLook() {
    const box = $('#look-accent');
    if (!box) return;
    const k = SS.look.get(), theme = $('[data-look=theme]');
    theme.innerHTML = SS.look.themes().map(([v, l]) => SS.ui.opt(v, l, v === k.theme)).join('');
    if (box.value !== k.accent.toLowerCase()) box.value = k.accent;
    $('[data-act=look-accent]').hidden = !k.own;
    $('#look-note').textContent = k.note;
  }
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.look; if (k) { SS.look.change(k, e.target.value); fillLook(); } });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', fillLook);
  actions['look-accent'] = () => { SS.look.change('accent', ''); fillLook(); $('#look-accent').focus(); };

  /* ---------------- app lock ---------------- */
  function lockSection() {
    if (!SS.native.on) return '';
    const k = SS.native.lock, after = [[0, 'Every time'], [1, 'After 1 minute away'], [5, 'After 5 minutes away'], [15, 'After 15 minutes away']];
    return `<section class="set"><h2>App lock</h2>
        ${k.available || k.on ? `<label class="check"><input type="checkbox" data-lock="on"${k.on ? ' checked' : ''}><span>Unlock with your fingerprint</span></label>
        <p class="hint">Your face or the phone’s PIN works too. This is for this phone only.</p>
        ${k.on ? `<label class="field">Ask again<select data-lock="minutes">${after.map(([v, l]) => SS.ui.opt(v, l, v === k.minutes)).join('')}</select></label>` : ''}`
    : '<p class="hint">To use your fingerprint here, first set a screen lock in your phone’s settings.</p>'}</section>`;
  }
  document.addEventListener('change', async e => {
    const k = e.target.dataset && e.target.dataset.lock;
    if (!k || SS.ui.state.drawing) return;
    const was = SS.native.lock;
    try {
      const now = await SS.native.setLock(k === 'on' ? { on: e.target.checked } : { minutes: +e.target.value });
      if (now.on !== was.on) toast(now.on ? 'The app lock is on.' : 'The app lock is off.');
      else if (now.minutes !== was.minutes) toast('Saved.');
    } catch (err) { toast(SS.ui.friendly(err)); }
    if (state.view === 'settings') SS.app.render();        // a cancelled change puts the box back
  });

  /* ---------------- screen ---------------- */
  views.settings = {
    title: 'Settings', icon: 'settings',
    render(L) {
      const s = L.settings(), S = SS.app.sync, on = SS.native.on;
      const notify = !on ? '' : SS.native.permission === 'granted' ? '<p class="hint">Notifications are allowed.</p>' : '<p class="hint">Notifications aren’t allowed yet, so reminders only show on the dashboard.</p><button type="button" class="btn" style="margin-top:8px" data-act="notify">Allow notifications</button>';
      return `<div class="head"><h1>Settings</h1></div>
      <section class="set"><h2>Reminders</h2><p class="hint">${on ? 'Your phone' : 'The Android app'} reminds you every day at this time while a card has purchases that are ready to pay.</p>
        <label class="field">Reminder time<input type="time" data-setting="reminderTime" value="${s.reminderTime}"></label>${notify}</section>
      <section class="set"><h2>Church donations</h2><label class="field">Percent of each paycheck<input type="text" inputmode="decimal" data-setting="tithingRatePercent" value="${s.tithingRatePercent}"></label>
        <p class="hint">Changing this affects new paychecks only.</p>
        <label class="check"><input type="checkbox" data-setting="tithingReminderOn"${s.tithingReminderOn ? ' checked' : ''}><span>Remind me on Sundays when tithing is owed</span></label>
        ${L.fastCategory() ? `<label class="field">Usual fast offering in a church payment<input type="text" inputmode="decimal" data-setting="fastOfferingCents" value="${SS.money.plain(s.fastOfferingCents)}"></label>
        <p class="hint">When you import a church payment, this much goes to ${esc(L.fastCategory().name)} and the rest to ${esc(L.categoryName(SS.model.FIXED.tithing))}. Enter 0 to stop splitting them.</p>` : ''}${L.unsplitGifts().length ? `<button type="button" class="btn" style="margin-top:12px" data-act="gifts-split">Split past church payments</button>` : ''}</section>
      ${lockSection()}
      ${lookSection()}
      <section class="set"><h2>Sync between devices</h2>
        ${S.on ? `<p role="status" id="sync-status">${esc(syncText(S))}</p><div class="btnrow" style="margin-top:12px">${S.state === 'locked' ? '<button type="button" class="btn primary" data-act="sync-unlock">Unlock sync</button>' : S.state === 'needs-passphrase' ? '<button type="button" class="btn primary" data-act="sync-new">Enter new passphrase</button>' : '<button type="button" class="btn primary" data-act="sync-now">Sync now</button><button type="button" class="btn" data-act="sync-pass">Change passphrase</button>'}<button type="button" class="btn" data-act="sync-off">Turn off sync</button></div>`
          : `<p>Keep the same budget on all your devices. Your data is locked with a passphrase, then saved to a secret gist in your GitHub account. Receipt photos stay on the phone that took them.</p><button type="button" class="btn primary" style="margin-top:12px" data-act="sync-on">Turn on sync</button>`}</section>
      <section class="set"><h2>Backup</h2><p>Saves everything except receipt photos to one file. The file isn’t locked, so keep it somewhere private.</p>
        <div class="btnrow" style="margin-top:12px"><button type="button" class="btn" data-act="backup">Save a backup</button><button type="button" class="btn" data-act="restore">Restore from a backup</button></div></section>
      ${L.clearable().length ? '<section class="set"><h2>Start over</h2><p>Clear every transaction, then set up again from your statements. Categories, payee rules and payment methods stay.</p><button type="button" class="btn danger" style="margin-top:12px" data-act="clear-tx">Clear transactions</button></section>' : ''}
      <section class="set"><p class="muted">Your data is kept in ${on ? 'this app on your phone. Uninstalling the app deletes it' : 'this browser on this device. Clearing the browser’s site data deletes it'}, so turn on sync or save backups.</p></section>`;
    },
  };
  document.addEventListener('change', async e => {
    const k = e.target.dataset && e.target.dataset.setting;
    if (!k) return;
    const x = e.target, L = SS.app.L, v = x.type === 'checkbox' ? x.checked : k === 'fastOfferingCents' ? (SS.money.parse(x.value) ?? NaN) : k === 'tithingRatePercent' ? (/^\d{1,3}(\.\d{1,2})?$/.test(x.value.trim()) ? +x.value : NaN) : x.value;
    try { await L.saveSettings({ [k]: v }); toast('Saved.'); if (k === 'tithingReminderOn' && v && SS.native.permission !== 'granted') SS.native.askToNotify(); }
    catch (err) { toast(SS.ui.friendly(err)); x.value = k === 'fastOfferingCents' ? SS.money.plain(L.settings()[k]) : L.settings()[k]; }
  });

  actions.notify = () => (SS.native.permission === 'denied' ? toast('Turn on notifications for Senine Saver in your phone’s settings, under Apps.') : SS.native.askToNotify());
  actions['sync-on'] = connect;
  actions['sync-now'] = async () => { const S = SS.app.sync; await S.now(); toast(syncText(S)); };
  actions['sync-unlock'] = unlock;
  actions['sync-new'] = enterNew;
  actions['sync-pass'] = () => openForm({ title: 'Change passphrase', ok: 'Change it', body: `<p>Your other devices will ask for the new one the next time they sync.</p>${newPass()}`,
    onSubmit: async v => { checkNew(v); await SS.app.sync.changePassphrase(v.pass); await SS.app.L.saveSettings({ passphraseHint: SS.clean(v.hint) }); toast('Passphrase changed.'); } });
  actions['sync-off'] = async () => { if (await confirmBox({ title: `Turn off sync on ${here()}?`, body: 'Your data stays here and in the gist, but changes won’t reach your other device anymore.', ok: 'Turn off sync' })) { await SS.app.sync.stop(); toast('Sync is off.'); } };

  actions.backup = async () => { if (await SS.native.saveFile(`senine-saver-backup-${SS.dates.today()}.json`, JSON.stringify(SS.backup.make(SS.app.store)))) toast('Backup saved.'); };
  actions['gifts-split'] = async () => {
    const L = SS.app.L, list = L.unsplitGifts(), usual = SS.money.fmt(L.settings().fastOfferingCents), fast = L.fastCategory().name;
    if (!(await confirmBox({ title: `Split ${list.length === 1 ? '1 payment' : `${list.length} payments`}?`, body: `${usual} of each one moves from ${L.categoryName(SS.model.FIXED.tithing)} to ${fast}. Payments that are exactly your tithing on something you received are left alone. This changes those months’ budgets and what tithing you owe. You can change any one of them afterwards.`, ok: 'Split' }))) return;
    const done = await L.splitGifts();
    toast(`Split ${done.count}.`, { action: 'Undo', onAction: () => done.undo().then(() => toast('They’re back in one piece.'), e => toast(SS.ui.friendly(e))) });
  };
  actions['clear-tx'] = async () => {
    const L = SS.app.L, n = L.store.all('Transaction').length, photos = SS.native.on && L.store.all('Receipt').length;
    let done;
    if (!(await openForm({
      title: 'Clear all transactions?', ok: n ? `Clear ${n}` : 'Clear', danger: true,
      extra: '<button type="button" class="btn left" data-extra="backup">Save a backup first</button>',
      body: `<p>This deletes ${!n ? 'nothing you can see, but lets statements you undid or deleted be imported again' : n === 1 ? 'your 1 transaction' : `all ${n} transactions`}${n ? ', including paychecks, card payoffs and starting money' : ''}${photos ? ', and receipts with their photos' : ''}${SS.app.sync.on ? '. It also clears them on your other devices' : ''}.</p>
        <label class="check"><input type="checkbox" name="assigned"><span>Also take back all the money you’ve assigned to categories</span></label>
        <p class="hint">If you leave that money assigned, To assign can drop below $0 until your income is back in.</p>`,
      onExtra: async () => { await actions.backup(); return false; },
      onSubmit: async v => { done = await L.clearTransactions({ assigned: !!v.assigned }); },
    }))) return;
    location.hash = '#import';
    toast(`${done.count ? `Cleared ${done.count}` : 'Cleared'}. Choose your statements to set up again.`, { action: 'Undo', onAction: () => done.undo().then(() => toast('They’re back.'), e => toast(SS.ui.friendly(e))) });
  };
  function pickFile() {
    return new Promise(resolve => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = () => resolve(i.files[0]); i.oncancel = () => resolve(null); i.click(); });
  }
  async function restore() {
    const f = await pickFile();
    if (!f) return false;
    const b = SS.backup.read(await f.text()), { store } = SS.app;
    let mode = 'combine';
    if (SS.app.isSetUp()) {
      mode = await openForm({
        title: 'Restore this backup?', ok: 'Restore', body: `<p>It was made ${esc(SS.dates.dayLabel(SS.dates.ofDate(new Date(b.exportedAt))))}.</p>${SS.ui.chips('mode', [['combine', 'Add what’s missing'], ['replace', 'Go back to it']], 'combine')}
          <p class="hint"><strong>Add what’s missing</strong> keeps the newer copy of everything. <strong>Go back to it</strong> undoes everything since the backup, on your synced devices too.</p>`, onSubmit: v => v.mode });
      if (!mode) return false;
      if (mode === 'replace' && !(await confirmBox({ title: 'Undo everything since this backup?', body: 'Changes and transactions made after it are removed.', ok: 'Go back to it', danger: true }))) return false;
    }
    await SS.backup[mode](store, b);
    toast('Backup restored.');
    return true;
  }
  actions.restore = restore;
  Object.assign(SS.ui, { syncText, syncBanner, connect, restore, fillLook });
})(globalThis);
