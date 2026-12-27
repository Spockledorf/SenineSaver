/* Light or dark, the color theme and the accent color. Runs in the page's head, so the first thing drawn
   already has the right colors. The choice stays on this device: it's kept in localStorage, apart from
   the records that sync and go into backups. */
(function (root) {
  'use strict';
  const SS = root.SS, { colors } = SS, KEY = 'seninesaver-look', el = document.documentElement;
  const C = root.Capacitor, P = C && C.isNativePlatform && C.isNativePlatform() ? C.Plugins || {} : {};
  let set = {}, used = null, applied = [], bars = '';

  function load() {
    set = { mode: '', theme: '', accent: '', phone: null };
    try {
      const s = JSON.parse(localStorage.getItem(KEY)) || {};
      if (s.mode === 'light' || s.mode === 'dark') set.mode = s.mode;
      if (Object.hasOwn(colors.THEMES, s.theme || '')) set.theme = s.theme;
      if (colors.HEX.test(s.accent || '')) set.accent = s.accent;
      if (P.Look && colors.fromPhone(s.phone)) set.phone = s.phone;
    } catch (e) { /* nothing saved, or storage is off */ }
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch (e) { /* it still applies until the app closes */ } };

  function apply() {
    used = colors.resolve(set);
    if (set.mode) el.dataset.mode = set.mode; else delete el.dataset.mode;
    applied.forEach(k => el.style.removeProperty(k));
    applied = Object.keys(used.vars);
    applied.forEach(k => el.style.setProperty(k, used.vars[k]));
    /* The browser's address bar, and the phone's status and navigation bar icons. */
    const [light, dark] = document.querySelectorAll('meta[name=theme-color]'), only = set.mode && used.paper[set.mode === 'dark' ? 1 : 0];
    if (light) light.content = only || used.paper[0];
    if (dark) dark.content = only || used.paper[1];
    const style = set.mode ? set.mode.toUpperCase() : 'DEFAULT';
    if (P.SystemBars && style !== bars) { bars = style; P.SystemBars.setStyle({ style }).catch(e => console.error(e)); }
  }
  /* The phone's palette can change at any time, so it's read again whenever the app comes back. */
  async function refresh() {
    if (!P.Look) return;
    let phone = null;
    try { phone = await P.Look.palette(); } catch (e) { console.error(e); return; }
    if (!colors.fromPhone(phone)) phone = null;
    if (JSON.stringify(phone) === JSON.stringify(set.phone)) return;
    set.phone = phone; save(); apply();
  }
  SS.look = {
    refresh,
    get: () => ({ mode: set.mode, theme: used.id, accent: used.acc[isDark() ? 1 : 0], own: !!set.accent, note: set.accent ? colors.accentNote(used) : '' }),
    themes: () => Object.entries(colors.THEMES).filter(([k]) => k !== 'phone' || set.phone).map(([k, t]) => [k, t.name]),
    /* A new theme starts with its own accent. */
    change(k, v) { set[k] = v; if (k === 'theme') set.accent = ''; save(); apply(); },
  };
  const isDark = () => (set.mode ? set.mode === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
  window.addEventListener('storage', e => { if (e.key === KEY) { load(); apply(); } });      // changed in another tab
  load(); apply();
})(globalThis);
