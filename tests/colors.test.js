'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
require('../js/core/colors.js');
const { colors } = globalThis.SS;
/* A phone's palette, in green. */
const GREEN = { accent1_100: '#ADF0D0', accent1_200: '#4CDF99', accent1_300: '#22C376', accent1_500: '#188852', accent1_600: '#136C41', accent1_700: '#0E5131', accent3_200: '#C5C2EB', accent3_600: '#544DC4',
  neutral1_10: '#FBFCFC', neutral1_50: '#EDF1EF', neutral1_100: '#DBE4E0', neutral1_800: '#26332D', neutral1_900: '#161D1A', neutral2_200: '#C6C6C6', neutral2_300: '#ABABAB', neutral2_400: '#909090', neutral2_500: '#767676', neutral2_700: '#464646' };
const css = fs.readFileSync(path.join(__dirname, '../css/app.css'), 'utf8');
const standard = Object.fromEntries([...css.matchAll(/(--[\w-]+):light-dark\((#\w{6}),(#\w{6})\)/g)].map(m => [m[1], [m[2], m[3]]]));

test('the phone’s colors are used until a theme is picked, and only where there are any', () => {
  assert.equal(colors.resolve({ phone: GREEN }).id, 'phone');
  assert.deepEqual(colors.resolve({ phone: GREEN }).acc, ['#136C41', '#4CDF99']);
  assert.equal(colors.resolve({ phone: GREEN, theme: 'warm' }).id, 'warm');
  assert.equal(colors.resolve({}).id, 'std');
  assert.deepEqual(colors.resolve({}).vars, {}, 'the standard theme is the stylesheet itself');
  assert.equal(colors.resolve({ theme: 'phone' }).id, 'std');
  assert.equal(colors.resolve({ phone: { ...GREEN, neutral1_50: 'red;x' } }).id, 'std');
  assert.equal(colors.resolve({ phone: {}, theme: 'toString' }).id, 'std');
});

test('text is readable in every theme, light and dark', () => {
  for (const theme of Object.keys(colors.THEMES)) {
    const { vars, acc } = colors.resolve({ theme, phone: GREEN });
    const get = k => { const m = /^light-dark\((#\w{6}),(#\w{6})\)$/.exec(vars[k] || ''); return m ? [m[1], m[2]] : standard[k]; };
    if (theme === 'std') assert.deepEqual([acc, get('--paper'), get('--sheet')], [get('--brand'), colors.THEMES.std.paper, colors.THEMES.std.sheet]);
    for (const i of [0, 1]) {
      for (const text of ['--ink', '--muted', '--brand', '--red']) for (const on of ['--paper', '--sheet']) {
        const c = colors.contrast(get(text)[i], get(on)[i]);
        assert.ok(c >= 4.5, `${theme} ${i ? 'dark' : 'light'}: ${text} on ${on} is ${c.toFixed(2)}`);
      }
      assert.ok(colors.contrast(get('--on-brand')[i], get('--brand')[i]) >= 4.5, `${theme}: button text`);
      assert.ok(colors.contrast(get('--rule-strong')[i], get('--sheet')[i]) >= (theme === 'std' ? 2.5 : 3), `${theme} ${i ? 'dark' : 'light'}: box outlines`);
    }
  }
});

test('an accent of your own changes the accent only, and warns when it’s hard to read', () => {
  const plain = colors.resolve({ phone: GREEN }), own = colors.resolve({ phone: GREEN, accent: '#112233' });
  assert.equal(own.vars['--paper'], plain.vars['--paper']);
  assert.equal(own.vars['--brand'], 'light-dark(#112233,#112233)');
  assert.equal(own.vars['--on-brand'], 'light-dark(#FFFFFF,#FFFFFF)');
  assert.match(own.vars['--brand-wash'], /^color-mix/);
  assert.match(colors.accentNote(own), /dark mode/);
  assert.match(colors.accentNote(colors.resolve({ accent: '#ffff99' })), /light background/);
  assert.equal(colors.accentNote(colors.resolve({ accent: '#3f7fbf' })), '');
  assert.deepEqual(colors.resolve({ accent: 'red' }).vars, {});
});
