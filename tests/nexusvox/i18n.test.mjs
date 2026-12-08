// node --test 'tests/nexusvox/*.test.mjs'
// Khmer and English are peer languages: every string exists in both, with the
// same placeholders, and every key the code names exists.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import en from '../../nexusvox/js/i18n/en.js';
import km from '../../nexusvox/js/i18n/km.js';

const ROOT = fileURLToPath(new URL('../../nexusvox/', import.meta.url));
const base = (k) => k.replace(/_(zero|one|two|few|many|other)$/, '');

/** base key → set of {placeholder} names across its plural forms */
function placeholders(dict) {
  const map = new Map();
  for (const [key, value] of Object.entries(dict)) {
    const b = base(key);
    if (!map.has(b)) map.set(b, new Set());
    for (const m of String(value).matchAll(/\{(\w+)\}/g)) map.get(b).add(m[1]);
  }
  return map;
}

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'i18n' ? [] : sourceFiles(p);
    return /\.(js|html)$/.test(e.name) ? [p] : [];
  });
}

test('both languages define the same strings', () => {
  const a = [...placeholders(en).keys()].toSorted();
  const b = [...placeholders(km).keys()].toSorted();
  assert.deepEqual(b.filter((k) => !a.includes(k)), [], 'in Khmer only');
  assert.deepEqual(a.filter((k) => !b.includes(k)), [], 'missing from Khmer');
});

test('both languages fill the same placeholders', () => {
  const kmHolders = placeholders(km);
  const mismatched = [...placeholders(en)]
    .filter(([k, s]) => [...s].toSorted().join() !== [...(kmHolders.get(k) || [])].toSorted().join())
    .map(([k]) => k);
  assert.deepEqual(mismatched, []);
});

test('no string is empty', () => {
  for (const [name, dict] of [['en', en], ['km', km]]) {
    const empty = Object.entries(dict).filter(([, v]) => !String(v).trim()).map(([k]) => k);
    assert.deepEqual(empty, [], `${name} has empty strings`);
  }
});

test('every key named in the code exists', () => {
  const patterns = [
    /\bt\(\s*'([\w.-]+)'/g,
    /\bi18n(?:Aria|Ph|Title)?\s*:\s*'([\w.-]+)'/g,
    /data-i18n(?:-aria|-ph|-title)?="([\w.-]+)"/g,
  ];
  const used = new Set();
  for (const file of sourceFiles(ROOT)) {
    const src = fs.readFileSync(file, 'utf8');
    for (const re of patterns) for (const m of src.matchAll(re)) used.add(m[1]);
  }
  assert.ok(used.size > 100, `only ${used.size} keys found: the scan patterns have drifted`);
  const missing = [...used].filter((k) => en[k] === undefined && en[`${k}_other`] === undefined);
  assert.deepEqual(missing, []);
});
