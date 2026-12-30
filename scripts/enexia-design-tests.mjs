import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { choiceIndex, matchesFilter } from '../src/enexia/interaction.ts';

const css = name => readFileSync(new URL('../src/enexia/' + name + '.css', import.meta.url), 'utf8');
const foundation = css('foundation');

test('keyboard navigation wraps, respects RTL and leaves activation to the user', () => {
  assert.equal(choiceIndex('ArrowLeft', 0, 4), 3);
  assert.equal(choiceIndex('ArrowRight', 3, 4), 0);
  assert.equal(choiceIndex('ArrowRight', 0, 4, true), 3);
  assert.equal(choiceIndex('Home', 2, 3), 0);
  assert.equal(choiceIndex('End', 0, 3), 2);
  for (const key of ['Tab','Escape','Enter',' ','a']) assert.equal(choiceIndex(key, 0, 3), null);
  assert.equal(choiceIndex('Home', -1, 0), null);
});

test('member and app filters handle accents, Vietnamese names, punctuation and word order', () => {
  assert.ok(matchesFilter('Đặng Thị Ánh', ' anh  DANG '));
  assert.ok(matchesFilter('Memoire · Sales and follow-up', 'sales memoire'));
  assert.ok(matchesFilter('Atlas · Knowledge', '   '));
  assert.ok(!matchesFilter('Atlas · Knowledge', 'atlas .*'));
  assert.ok(!matchesFilter('Memoire', 'memoire atlas'));
});

test('each shared stylesheet uses declared theme tokens and leaves host defaults alone', () => {
  const tokens = new Set(Array.from(foundation.matchAll(/(--en-[\w-]+):/g), match => match[1]));
  for (const name of ['foundation','activity','admin','agent','analytics','copilot','discovery','entities','insights','switcher']) {
    const sheet = css(name);
    if (name !== 'foundation') assert.doesNotMatch(sheet, /#[\da-f]{3,8}\b/i);
    assert.doesNotMatch(sheet, /(?:^|\})\s*(?:html|body|:root|\*)\s*\{/m);
    for (const [,key] of sheet.matchAll(/var\(\s*(--[\w-]+)/g)) {
      if (name === 'foundation' && ['--enx-brand', '--enx-font'].includes(key)) continue;
      assert.ok(tokens.has(key), name + ' ' + key);
    }
  }
});

test('default text, actions and focus indicators retain contrast against their surfaces', () => {
  function luminance(key) {
    const hex = foundation.match(new RegExp('--en-' + key + ': [^;]*?#([a-f0-9]{6})'))[1];
    return hex.match(/../g).reduce((sum, pair, i) => {
      const v = parseInt(pair, 16) / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
  }
  for (const [ink, paper] of [['ink','surface'],['muted','paper'],['brand','soft'],['brand','surface'],
    ['success','positive'],['error','paper'],['focus','surface']]) {
    assert.ok((luminance(paper) + 0.05) / (luminance(ink) + 0.05) >= 4.5, ink + ' on ' + paper);
  }
});
