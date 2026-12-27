/* Color themes: which colors each one uses. js/ui/look.js puts them on the page. Every color comes as
   a pair, [in light, in dark]. The standard colors themselves are in css/app.css. */
(function (root) {
  'use strict';
  const SS = root.SS = root.SS || {};
  const HEX = /^#[0-9a-f]{6}$/i;
  const THEMES = {
    phone: { name: 'My phone’s colors' },
    std: { name: 'Standard blue', acc: ['#1F4E79', '#7FB3DF'], paper: ['#EBF0F5', '#0E161E'], sheet: ['#F9FBFD', '#15212C'] },
    slate: { name: 'Slate', acc: ['#1A5FB4', '#7DB2F2'], paper: ['#D3DBE5', '#131A22'], sheet: ['#FFFFFF', '#1A222C'],
      vars: { '--rule': ['#C1CCDA', '#2E3A48'], '--rule-strong': ['#7088A6', '#5F728B'], '--ink': ['#14233A', '#E3EAF2'], '--muted': ['#475569', '#A3B1C2'] } },
    warm: { name: 'Warm sand', acc: ['#9A3412', '#F0A070'], paper: ['#E9E3D8', '#1A1815'], sheet: ['#FFFDF9', '#23201C'],
      vars: { '--rule': ['#D5CAB8', '#3A342C'], '--rule-strong': ['#94825F', '#786D58'], '--ink': ['#2A2019', '#F0EAE0'], '--muted': ['#5F5648', '#B5AB9B'] } },
    hc: { name: 'High contrast', acc: ['#0033A0', '#8CC8FF'], paper: ['#FFFFFF', '#000000'], sheet: ['#FFFFFF', '#000000'],
      vars: { '--rule': ['#000000', '#FFFFFF'], '--rule-strong': ['#000000', '#FFFFFF'], '--ink': ['#000000', '#FFFFFF'], '--muted': ['#262626', '#DCDCDC'], '--red': ['#A00000', '#FF9C90'], '--amber': ['#5C3C00', '#FFD27A'] } },
  };

  /* The phone's own palette (Android 12 and up), using the shades Android's own apps use for each job.
     Null if any shade is missing. */
  const SHADES = {
    paper: ['neutral1_50', 'neutral1_900'], sheet: ['neutral1_10', 'neutral1_800'], acc: ['accent1_600', 'accent1_200'],
    '--rule': ['neutral2_200', 'neutral2_700'], '--rule-strong': ['neutral2_500', 'neutral2_400'], '--ink': ['neutral1_900', 'neutral1_100'], '--muted': ['neutral2_700', 'neutral2_300'],
    '--brand-press': ['accent1_700', 'accent1_100'], '--brand-wash': ['accent1_100', 'accent1_700'], '--bar': ['accent1_500', 'accent1_300'], '--bar-quiet': ['accent1_200', 'accent1_600'], '--focus': ['accent3_600', 'accent3_200'],
  };
  function fromPhone(p) {
    const t = { name: THEMES.phone.name, vars: {} };
    for (const [k, pair] of Object.entries(SHADES)) {
      const v = pair.map(s => p && p[s]);
      if (!v.every(x => HEX.test(x))) return null;
      if (k.startsWith('--')) t.vars[k] = v; else t[k] = v;
    }
    return t;
  }

  const lum = hex => { const c = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const textOn = c => (contrast(c, '#FFFFFF') >= contrast(c, '#111111') ? '#FFFFFF' : '#111111');
  const pair = v => `light-dark(${v[0]},${v[1]})`;
  /* The button, link, tint and meter colors that follow from one accent color. */
  const accentVars = acc => ({
    '--brand': pair(acc), '--on-brand': pair(acc.map(textOn)), '--brand-press': 'color-mix(in srgb,var(--brand) 84%,var(--ink))', '--brand-wash': 'color-mix(in srgb,var(--brand) 16%,var(--sheet))',
    '--bar': 'var(--brand)', '--bar-quiet': 'color-mix(in srgb,var(--brand) 45%,var(--sheet))', '--focus': 'var(--brand)',
  });

  /* What a choice comes to: the theme really used, its page, panel and accent colors, and the CSS
     variables to set. No theme picked means the phone's colors if it has them, else the standard ones. */
  function resolve({ theme, accent, phone } = {}) {
    const mine = fromPhone(phone);
    let id = Object.hasOwn(THEMES, theme || '') ? theme : mine ? 'phone' : 'std';
    if (id === 'phone' && !mine) id = 'std';
    const t = id === 'phone' ? mine : THEMES[id], own = HEX.test(accent || ''), acc = own ? [accent, accent] : t.acc, vars = {};
    if (id !== 'std') {
      Object.assign(vars, { '--paper': pair(t.paper), '--sheet': pair(t.sheet) }, accentVars(acc));
      for (const [k, v] of Object.entries(t.vars)) if (!own || !Object.hasOwn(accentVars(acc), k)) vars[k] = pair(v);
    } else if (own) Object.assign(vars, accentVars(acc));
    return { id, vars, acc, paper: t.paper, sheet: t.sheet };
  }
  /* A warning when an accent is hard to read as text, or ''. */
  function accentNote({ acc, sheet }) {
    if (contrast(acc[0], sheet[0]) < 3) return 'Hard to read on the light background. Pick a darker color.';
    if (contrast(acc[1], sheet[1]) < 3) return 'Hard to read in dark mode. Pick a lighter color.';
    return '';
  }
  SS.colors = { THEMES, HEX, fromPhone, contrast, textOn, resolve, accentNote, SHADES: [...new Set(Object.values(SHADES).flat())] };
})(globalThis);
