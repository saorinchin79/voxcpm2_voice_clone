// node --test 'tests/nexusvox/*.test.mjs'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCues, CUE_MAX, FIRST_PART_MAX, forEngine, graphemeCount, graphemeSlice,
  hasKhmer, khmerTidy, MAX_PART, splitParts, splitSentences,
} from '../../nexusvox/js/text.js';

const KM = ['សួស្តី។', 'ថ្ងៃនេះអាកាសធាតុល្អណាស់។', 'ខ្ញុំចូលចិត្តអានសៀវភៅនៅពេលល្ងាច។'];
const squash = (s) => s.replace(/[\s​]/g, '');
// A part or cue must never begin with a Khmer dependent sign or end on a coeng:
// either would mean a written cluster was cut in two.
const brokenCluster = (s) => /^[ា-៓៝]/u.test(s) || s.endsWith('្');

test('graphemeCount counts what a reader sees', () => {
  assert.equal(graphemeCount('abc'), 3);
  assert.equal(graphemeCount('é'), 1);
  assert.equal(graphemeCount('👩‍👩‍👧'), 1);
  assert.equal(graphemeCount(''), 0);
  assert.equal(graphemeCount(null), 0);
  assert.ok(graphemeCount('ខ្ញុំ') < 'ខ្ញុំ'.length, 'Khmer signs join their base letter');
});

test('graphemeSlice never cuts a cluster', () => {
  assert.equal(graphemeSlice('éx', 1), 'é');
  assert.equal(graphemeSlice('abc', 5), 'abc');
  assert.equal(graphemeSlice('abc', 0), '');
});

test('forEngine drops zero-width marks and collapses spacing', () => {
  assert.equal(forEngine('  ក​ខ  \n គ﻿ '), 'កខ គ');
  assert.equal(forEngine('a⁠b'), 'ab');
});

test('splitSentences ends on Khmer, Latin and CJK marks', () => {
  assert.deepEqual(splitSentences(KM.join(' ')), KM);
  assert.deepEqual(splitSentences(KM.join('')), KM, 'Khmer often has no space after ។');
  assert.deepEqual(splitSentences('你好。今天天气很好！'), ['你好。', '今天天气很好！']);
  assert.deepEqual(splitSentences('Really?! Yes... fine'), ['Really?!', 'Yes...', 'fine']);
});

test('splitSentences keeps decimals whole and closing quotes attached', () => {
  assert.deepEqual(splitSentences('Pi is 3.14 today. Next one.'), ['Pi is 3.14 today.', 'Next one.']);
  assert.deepEqual(splitSentences('He said "Stop." Then he left.'), ['He said "Stop."', 'Then he left.']);
  assert.deepEqual(splitSentences('Line one\nLine two'), ['Line one', 'Line two']);
  assert.deepEqual(splitSentences('   '), []);
});

test('splitParts keeps paragraphs apart and marks their ends', () => {
  assert.deepEqual(splitParts('One. Two.\n\nThree.'), [
    { text: 'One. Two.', paraEnd: true },
    { text: 'Three.', paraEnd: true },
  ]);
  assert.equal(splitParts('A.\r\n  \r\nB.').length, 2, 'CRLF and whitespace-only lines separate paragraphs');
  assert.deepEqual(splitParts('Line one\nLine two'), [{ text: 'Line one Line two', paraEnd: true }]);
  assert.deepEqual(splitParts(''), []);
  assert.deepEqual(splitParts('ក​ខ។'), [{ text: 'កខ។', paraEnd: true }]);
});

test('splitParts packs whole sentences up to the engine limit', () => {
  const text = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
  const parts = splitParts(text);
  assert.ok(parts.length > 1);
  for (const p of parts) {
    assert.ok(p.text.length <= MAX_PART, `part of ${p.text.length} exceeds ${MAX_PART}`);
    assert.ok(p.text.endsWith('.'), 'a part ends on a sentence end');
  }
  assert.equal(squash(parts.map((p) => p.text).join('')), squash(text));
  assert.deepEqual(parts.map((p) => p.paraEnd), parts.map((_, i) => i === parts.length - 1));
});

test('splitParts can start with a shorter part for streaming', () => {
  const text = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
  const plain = splitParts(text);
  const quick = splitParts(text, { firstMax: FIRST_PART_MAX });
  assert.ok(quick[0].text.length <= FIRST_PART_MAX);
  assert.ok(quick[0].text.length < plain[0].text.length);
  for (const p of quick.slice(1)) assert.ok(p.text.length <= MAX_PART);
  assert.equal(squash(quick.map((p) => p.text).join('')), squash(text));
});

test('splitParts cuts a sentence only when it exceeds the engine limit', () => {
  const sentence = `${'word '.repeat(50).trim()}.`;
  assert.ok(sentence.length > FIRST_PART_MAX && sentence.length <= MAX_PART);
  assert.deepEqual(splitParts(sentence, { firstMax: FIRST_PART_MAX }), [{ text: sentence, paraEnd: true }]);
});

test('splitParts cuts unspaced Khmer at word boundaries', () => {
  const run = 'ខ្ញុំចូលចិត្តអានសៀវភៅនៅពេលល្ងាច'.repeat(20);
  assert.ok(run.length > MAX_PART);
  const parts = splitParts(run);
  assert.ok(parts.length >= 2);
  for (const p of parts) {
    assert.ok(p.text.length <= MAX_PART);
    assert.ok(!brokenCluster(p.text), `cluster cut at: ${p.text.slice(0, 8)}…${p.text.slice(-8)}`);
  }
  assert.equal(squash(parts.map((p) => p.text).join('')), run);
});

test('buildCues shares each part’s time across its sentences', () => {
  const parts = [
    { text: 'Hello there. This is a test.', start: 0, end: 4, index: 0 },
    { text: KM.join(''), start: 4.25, end: 12, index: 1 },
  ];
  const cues = buildCues(parts);
  assert.deepEqual(cues.map((c) => c.text), ['Hello there.', 'This is a test.', ...KM]);
  assert.deepEqual(cues.map((c) => c.part), [0, 0, 1, 1, 1]);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[1].end, 4);
  assert.equal(cues[2].start, 4.25);
  assert.equal(cues[4].end, 12);
  assert.ok(Math.abs(cues[0].end - (4 * 12) / 27) < 0.001, 'split by grapheme weight');
  for (let i = 0; i + 1 < cues.length; i++) {
    if (cues[i].part === cues[i + 1].part) assert.equal(cues[i].end, cues[i + 1].start);
    assert.ok(cues[i].end > cues[i].start);
  }
});

test('buildCues breaks a long sentence into readable groups', () => {
  const long = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
  const khmer = 'ខ្ញុំចូលចិត្តអានសៀវភៅនៅពេលល្ងាច'.repeat(8);
  for (const text of [long, khmer]) {
    assert.ok(graphemeCount(text) > CUE_MAX);
    const cues = buildCues([{ text, start: 0, end: 20, index: 0 }]);
    assert.ok(cues.length > 1);
    for (const c of cues) {
      assert.ok(graphemeCount(c.text) <= CUE_MAX);
      assert.ok(!brokenCluster(c.text));
    }
    assert.equal(squash(cues.map((c) => c.text).join('')), squash(text));
    assert.equal(cues.at(-1).end, 20);
  }
  assert.deepEqual(buildCues([{ text: '  ', start: 0, end: 1, index: 0 }]), []);
});

test('khmerTidy turns Khmer word gaps into zero-width spaces only', () => {
  assert.equal(khmerTidy('សួស្តី ថ្ងៃនេះ'), 'សួស្តី​ថ្ងៃនេះ');
  assert.equal(khmerTidy(' hello   world '), 'hello world');
  assert.equal(khmerTidy('ខ្ញុំ ok ខ្ញុំ'), 'ខ្ញុំ ok ខ្ញុំ');
  assert.ok(hasKhmer('abc ក'));
  assert.ok(!hasKhmer('abc'));
});
