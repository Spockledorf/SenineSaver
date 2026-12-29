/* What the Android app adds to the page: reminders, icon shortcuts, the back button, receipt photos,
   the app lock and secure storage. In a browser every function here does nothing. */
(function (root) {
  'use strict';
  const SS = root.SS, C = root.Capacitor, { esc, icon, toast, openForm, friendly } = SS.ui;
  const on = !!(C && C.isNativePlatform && C.isNativePlatform());
  const P = on ? C.Plugins || {} : {};
  const N = SS.native = { on, plugins: P };
  let ready = false, waiting = [];
  /* Taps can arrive before the data is loaded. */
  const whenReady = fn => (ready ? fn() : waiting.push(fn));
  const closeDialogs = () => SS.ui.$$('dialog[open]').forEach(d => d.close());

  N.start = async () => {
    await SS.look.refresh(); await N.refreshLock();
    photos = new Set((await SS.app.store.db.get('photos')) || []);
    ready = true;
    const w = waiting; waiting = []; w.forEach(f => f());
    if (!on) return;
    for (const id of [...photos]) { const r = SS.app.store.raw(id); if (!r || r.deleted) await N.dropPhoto(id); }
    await N.refreshPermission();
    N.replan(); takeShortcut();
  };

  /* ---------------- reminders ---------------- */
  /* Set ahead of time as dated alarms, the way Timecard does it, so they arrive with the app closed.
     The notifications plugin sets them again after the phone restarts. */
  N.permission = 'none';
  N.refreshPermission = async () => {
    if (!on) return;
    try { const p = (await P.LocalNotifications.checkPermissions()).display; N.permission = /^prompt/.test(p) ? 'prompt' : p; } catch (e) { N.permission = 'none'; }
  };
  N.askToNotify = async () => {
    if (!on) return;
    try { await P.LocalNotifications.requestPermissions(); } catch (e) { console.error(e); }
    await N.refreshPermission();
    signature = null; N.replan();
    if (N.permission !== 'granted') toast('Without notifications, payoff reminders only show on the dashboard. You can allow them in Settings.');
    if (SS.ui.state.view === 'settings') SS.app.render();
  };
  let signature = null, timer = null, chain = Promise.resolve();
  N.replan = () => { if (on && ready) { clearTimeout(timer); timer = setTimeout(apply, 200); } };
  function apply() {
    if (N.permission !== 'granted') return;
    const LN = P.LocalNotifications, L = SS.app.L;
    const list = SS.reminders.plan(L, Date.now()).map(p => ({ ...p, id: SS.reminders.idOf(p) }));
    const sig = list.map(p => p.id).join();
    if (sig === signature) return;
    const first = signature === null;      // set every alarm again once per launch, in case Android dropped some
    signature = sig;
    chain = chain.then(async () => {
      if (first) {
        await LN.createChannel({ id: 'payoff', name: 'Card payoff reminders', description: 'When card purchases are ready to pay off', importance: 4, visibility: 0, vibration: true });
        await LN.createChannel({ id: 'tithing', name: 'Tithing reminders', importance: 3, visibility: 0 });
      }
      const have = new Set((await LN.getPending()).notifications.map(n => n.id)), want = new Set(list.map(p => p.id));
      const drop = [...have].filter(id => !want.has(id));
      if (drop.length) await LN.cancel({ notifications: drop.map(id => ({ id })) });
      const now = Date.now(), fresh = list.filter(p => (first || !have.has(p.id)) && p.at > now);
      if (fresh.length) await LN.schedule({ notifications: fresh.map(p => ({ id: p.id, title: p.title, body: p.body, largeBody: p.body, extra: { kind: p.kind, cardId: p.cardId }, channelId: p.kind, smallIcon: 'ic_stat_coin', schedule: { at: new Date(p.at), allowWhileIdle: true } })) });
      /* Take away reminders already on screen for cards that have since been paid. */
      const shown = (await LN.getDeliveredNotifications()).notifications.filter(n => { const x = n.extra || n.data; return x && x.kind === 'payoff' && !(L.store.get(x.cardId) && L.card(x.cardId).readyCents); });
      if (shown.length) await LN.removeDeliveredNotifications({ notifications: shown });
    }).catch(e => { console.error(e); signature = null; });
  }
  function openReminder(x) {
    const L = SS.app.L;
    closeDialogs();
    location.hash = '#dashboard';
    if (!x || x.kind !== 'payoff' || !SS.app.isSetUp()) return;
    const card = L.store.get(x.cardId);
    if (!card || !L.card(card.id).readyCents) return toast(`Nothing is ready to pay${card ? ' on ' + card.name : ''} anymore.`);
    SS.ui.editTransaction({ type: 'cardPayoff', methodId: card.id });
  }
  if (on) P.LocalNotifications.addListener('localNotificationActionPerformed', r => whenReady(() => openReminder(r && r.notification && r.notification.extra)));

  /* ---------------- app icon shortcuts and the back button ---------------- */
  async function takeShortcut() {
    if (!on || !ready || !SS.app.isSetUp()) return;
    let r; try { r = await P.Shortcut.take(); } catch (e) { return; }
    if (!r || !r.action) return;
    closeDialogs();
    if (r.action === 'snap') N.capture('camera'); else SS.ui.editTransaction();
  }
  if (on) {
    P.Shortcut.addListener('shortcut', takeShortcut);
    P.App.addListener('backButton', () => {
      const d = SS.ui.$$('dialog[open]').pop();
      if (d) { if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close(); }
      else if (SS.ui.state.view !== 'dashboard' && SS.app.isSetUp()) location.hash = '#dashboard';
      else P.App.minimizeApp();
    });
    /* Android may close the app while the camera is open, then hand the photo over on restart. */
    P.App.addListener('appRestoredResult', r => { if (r && r.success && r.pluginId === 'Camera') whenReady(() => review(r.methodName === 'chooseFromGallery' ? r.data.results[0] : r.data, r.methodName !== 'chooseFromGallery')); });
  }

  /* ---------------- app lock ---------------- */
  /* The phone does the locking (AppLock.java). It covers this page until it's unlocked, so the page only
     shows the choice and passes on a change. */
  N.lock = { available: false, on: false, minutes: 1 };
  N.refreshLock = async () => { if (on) try { N.lock = await P.Lock.get(); } catch (e) { console.error(e); } };
  N.setLock = async patch => { N.lock = await P.Lock.set({ on: N.lock.on, minutes: N.lock.minutes, ...patch }); return N.lock; };

  /* ---------------- receipts ---------------- */
  N.snap = () => openForm({
    title: 'Add a receipt', ok: 'Take a photo', body: '<p>The photo is read on this phone and never leaves it.</p>',
    extra: `<button type="button" class="btn left" data-extra="gallery">Choose a photo</button>`, cancel: '',
    onSubmit: () => 'camera', onExtra: () => 'gallery',
  }).then(from => from && N.capture(from));

  N.capture = async from => {
    let shot;
    try {
      const size = { quality: 85, targetWidth: 2400, targetHeight: 2400, correctOrientation: true };
      shot = from === 'camera' ? await P.Camera.takePhoto({ ...size, saveToGallery: false }) : (await P.Camera.chooseFromGallery({ ...size, mediaType: 0, allowMultipleSelection: false, limit: 1 })).results[0];
    } catch (e) {
      if (!/cancel/i.test((e && e.message) || '')) { console.error(e); toast(/permission|denied|access/i.test((e && e.message) || '') ? 'Allow the camera for Senine Saver in your phone’s settings.' : 'Couldn’t get that photo. Try again, or add the purchase by typing.'); }
      return;
    }
    if (shot) await review(shot, from === 'camera');
  };
  async function review(shot, temporary) {
    if (!shot || !shot.uri) return;
    toast('Reading the receipt…');
    let text = '';
    try {
      const r = await P.TextRecognition.processImage({ path: /^(file|content):/.test(shot.uri) ? shot.uri : 'file://' + shot.uri, script: 'LATIN' });
      text = SS.receipts.rowsFromBlocks(r.blocks) || r.text || '';
    } catch (e) { console.error(e); }
    if (text) SS.ui.$('#toast').hidePopover(); else toast('Couldn’t read any text. Fill it in from the photo.');
    await SS.ui.editTransaction({ receipt: { parsed: SS.receipts.parse(text), photo: { webPath: shot.webPath || C.convertFileSrc(shot.uri), uri: shot.uri, temporary } } });
  }

  let photos = new Set();
  const fileOf = id => ({ path: `receipts/${id}.jpg`, directory: 'DATA' });
  const savePhotos = () => SS.app.store.db.set('photos', [...photos]);
  N.hasPhoto = id => photos.has(id);
  N.keepPhoto = async (id, photo) => {
    try {
      const blob = await (await fetch(photo.webPath)).blob();
      const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
      await P.Filesystem.writeFile({ ...fileOf(id), data, recursive: true });
      photos.add(id); await savePhotos();
    } catch (e) { console.error(e); toast('The purchase is saved, but its photo couldn’t be kept.'); }
    await N.discard(photo);
  };
  N.discard = async photo => { if (photo.temporary) { try { await P.Filesystem.deleteFile({ path: photo.uri.startsWith('/') ? 'file://' + photo.uri : photo.uri }); } catch (e) { /* Android clears it later */ } } };
  N.dropPhoto = async id => {
    if (!photos.has(id)) return;
    try { await P.Filesystem.deleteFile(fileOf(id)); } catch (e) { console.error(e); }
    photos.delete(id); await savePhotos();
  };
  N.showPhoto = async id => {
    try {
      const { uri } = await P.Filesystem.getUri(fileOf(id));
      await openForm({ title: 'Receipt', ok: 'Close', cancel: '', wide: true, body: `<img src="${esc(C.convertFileSrc(uri))}" alt="Receipt photo" style="width:100%;border-radius:10px">` });
    } catch (e) { toast('That photo is no longer on this phone.'); }
  };

  /* ---------------- files ---------------- */
  /* Browser: a download. Android: the share sheet, as Timecard does. Returns false if it was cancelled. */
  N.saveFile = async (name, text) => {
    if (!on) {
      const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return true;
    }
    const { uri } = await P.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    try { await P.Share.share({ title: name, files: [uri] }); return true; }
    catch (e) { if (/cancel/i.test((e && e.message) || '')) return false; throw e; }
  };
  N.resume = async () => {
    if (!on) return;
    SS.look.refresh().then(SS.ui.fillLook);
    const was = JSON.stringify([N.lock, N.permission]);
    await N.refreshLock(); await N.refreshPermission(); N.replan(); takeShortcut();
    /* Coming back from the phone's settings, where either of these can change. */
    if (SS.ui.state.view === 'settings' && was !== JSON.stringify([N.lock, N.permission])) SS.app.render();
  };
})(globalThis);
