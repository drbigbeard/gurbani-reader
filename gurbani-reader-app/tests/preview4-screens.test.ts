// Preview 4: the rules behind the screens that can be checked without a phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { backStep, BACK_HINT, BACK_TWICE } from '../src/ui/back.ts';
import { sisterSpellings } from '../src/lib/word-forms.ts';
import { openGateway } from '../scripts/lib/node-gateway.mjs';

const at = { keysOpen: false, overlayOpen: false, depth: 1, atHome: true, lastHintAt: 0, now: 10_000 };

test('Back: keyboard, then panel, then the screen beneath, then Home; one press leaves until the owner rules (B5, X8)', () => {
  assert.equal(backStep({ ...at, keysOpen: true, overlayOpen: true, depth: 3 }), 'keys');
  assert.equal(backStep({ ...at, overlayOpen: true, depth: 3 }), 'overlay');
  assert.equal(backStep({ ...at, depth: 3 }), 'pop');
  assert.equal(backStep({ ...at, atHome: false }), 'home');
  assert.equal(BACK_TWICE, false);
  assert.equal(backStep(at), 'leave');
});

test('Back twice, kept ready and apart: the first press only says so, the second within two seconds leaves', () => {
  assert.equal(backStep(at, true), 'hint');
  assert.equal(backStep({ ...at, lastHintAt: 9_000 }, true), 'leave');
  assert.equal(backStep({ ...at, lastHintAt: 7_000 }, true), 'hint');
  assert.equal(BACK_HINT, 'Press Back again to leave');
});

test('sister spellings follow the one closing-vowel rule and never include the word itself (E6)', () => {
  assert.deepEqual(sisterSpellings('ਨਾਮੁ'), ['ਨਾਮ', 'ਨਾਮਿ']);
  assert.deepEqual(sisterSpellings('ਨਾਮ'), ['ਨਾਮੁ', 'ਨਾਮਿ']);
  assert.deepEqual(sisterSpellings('ਤੁ'), []);
  assert.deepEqual(sisterSpellings('ਹਰਿ'), ['ਹਰ', 'ਹਰੁ']);
});

test('the word panel shows the line\'s own transliteration, and only when the two scripts run word for word (E7)', async () => {
  const { gateway, close } = await openGateway();
  try {
    const { romanInLine } = await import('../src/ui/where.ts');
    const [line] = await gateway.linesByIds(['line:banidb:1']);
    assert.equal(romanInLine({ gurmukhi: 'ਸਤਿ ਨਾਮੁ ॥', transliteration: 'sat naam ||' }, 1), 'naam');
    // ੴ is one word in Gurmukhi and two in the transliteration, so nothing is guessed for that line.
    assert.equal(romanInLine(line, 1), '');
    assert.equal(romanInLine({ gurmukhi: 'ਸਤਿ ਨਾਮੁ', transliteration: 'sat' }, 0), '');
    assert.equal(romanInLine(line, -1), '');
  } finally { close(); }
});

test('Raags inside a contributor: each Raag listed opens exactly the Shabads counted for it (F8)', async () => {
  const { gateway, close } = await openGateway();
  try {
    const guru = (await gateway.contributorSummaries(1000, 'all')).find(row => row.id === 'contributor:banidb:6');
    assert.ok(guru, 'the ninth Guru is listed');
    const raags = await gateway.contributorRaags(guru.id, 'source:G');
    assert.ok(raags.length > 5);
    for (const raag of raags) assert.equal((await gateway.raagUnits(raag.name, 'source:G', 1000, 0, guru.id)).length, raag.unitCount, raag.name);
    const { COMBINED_KAL_ID, SAVAIYE_BHATTS } = await import('../src/lib/presentation.ts');
    assert.deepEqual((await gateway.contributorRaags(COMBINED_KAL_ID, 'source:G')).map(row => row.name), [SAVAIYE_BHATTS]);
  } finally { close(); }
});

test('one rule sheet: every style in it is used by a screen, and no screen asks for a style it lacks (K10)', () => {
  const css = readFileSync(new URL('../src/ui/app.css', import.meta.url), 'utf8');
  const defined = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/gu)].map(found => found[1]));
  const source = ['../src/App.tsx', ...readdirSync(new URL('../src/ui/', import.meta.url)).filter(name => name.endsWith('.tsx')).map(name => `../src/ui/${name}`)]
    .map(path => readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n');
  const unused = [...defined].filter(name => !new RegExp(`['"\` ]${name}['"\` $]`, 'u').test(source));
  assert.deepEqual(unused, []);
  const asked = new Set([...source.matchAll(/className="([^"]+)"/gu)].flatMap(found => found[1].split(/\s+/u)));
  assert.deepEqual([...asked].filter(name => name && !defined.has(name)), []);
});

test('Gurmukhi is never bold and comes in four sizes; nothing on screen is smaller than 14px (G1 to G5)', () => {
  const css = readFileSync(new URL('../src/ui/app.css', import.meta.url), 'utf8');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(found => ({ selector: found[1].trim(), body: found[2] }));
  for (const rule of rules.filter(rule => /(^|[\s.,])\.?g(\b|$)/u.test(rule.selector) && /\.g\b/u.test(rule.selector) && !/gk/u.test(rule.selector))) {
    const weight = /font-weight:\s*([^;]+)/u.exec(rule.body)?.[1].trim();
    if (weight) assert.equal(weight, 'var(--gw)', rule.selector);
    const size = /font-size:\s*([^;]+)/u.exec(rule.body)?.[1].trim();
    if (size) assert.match(size, /var\(--g-(show|read|list|small)\)/u, rule.selector);
  }
  const fixed = [...css.matchAll(/font(?:-size)?:\s*(\d+)px/gu)].map(found => Number(found[1]));
  assert.ok(Math.min(...fixed) >= 14, String(Math.min(...fixed)));
  assert.match(css, /--tap: 48px/u);
});
