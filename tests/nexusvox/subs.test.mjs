// node --test 'tests/nexusvox/*.test.mjs'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, parseSubs, toSrt, toTxt, toVtt } from '../../nexusvox/js/subs.js';

const CUES = [
  { start: 0, end: 1.5, text: 'Hello' },
  { start: 1.5, end: 3.25, text: 'សួស្តី។' },
  { start: 3725.007, end: 3726, text: 'Two\nlines' },
];

function assertSameCues(actual, expected) {
  assert.equal(actual.length, expected.length);
  actual.forEach((c, i) => {
    assert.ok(Math.abs(c.start - expected[i].start) < 1e-6, `start ${c.start} vs ${expected[i].start}`);
    assert.ok(Math.abs(c.end - expected[i].end) < 1e-6, `end ${c.end} vs ${expected[i].end}`);
    assert.equal(c.text, expected[i].text);
  });
}

test('toSrt writes numbered cues with comma milliseconds', () => {
  assert.equal(toSrt(CUES), [
    '1', '00:00:00,000 --> 00:00:01,500', 'Hello', '',
    '2', '00:00:01,500 --> 00:00:03,250', 'សួស្តី។', '',
    '3', '01:02:05,007 --> 01:02:06,000', 'Two', 'lines', '',
  ].join('\n'));
});

test('toVtt writes a header, an optional note and dot milliseconds', () => {
  const vtt = toVtt(CUES, 'Made with NexusVox');
  assert.ok(vtt.startsWith('WEBVTT\n\nNOTE Made with NexusVox\n\n00:00:00.000 --> 00:00:01.500\nHello\n'));
  assert.ok(toVtt(CUES).startsWith('WEBVTT\n\n00:00:00.000'));
  assert.ok(!toVtt([{ start: 0, end: 1, text: 'a --> b' }], 'x --> y').includes('a -->'));
});

test('SRT and VTT both survive a round trip', () => {
  assertSameCues(parseSubs(toSrt(CUES)), CUES);
  assertSameCues(parseSubs(toVtt(CUES, 'note')), CUES);
});

test('export keeps every file valid', () => {
  // A blank line ends a cue in both formats, so it is folded into one break.
  assertSameCues(parseSubs(toSrt([{ start: 0, end: 1, text: 'a\n\n\nb' }])), [{ start: 0, end: 1, text: 'a\nb' }]);
  // Empty and zero-length cues are left out rather than written broken.
  assert.equal(toSrt([{ start: 1, end: 1, text: 'x' }, { start: 0, end: 1, text: '  ' }]), '');
  assert.equal(toTxt(CUES), 'Hello\nសួស្តី។\nTwo\nlines\n');
});

test('parseSubs reads what other tools write', () => {
  const src = [
    '﻿WEBVTT', '', 'NOTE written elsewhere', '',
    'second', '00:05.000 --> 00:06.000 align:start', '<i>Second</i>', '',
    'first', '00:01.000 --> 00:02.500', 'First', '',
    '00:09.000 --> 00:08.000', 'Backwards', '',
    'not a cue at all', '',
  ].join('\r\n');
  assertSameCues(parseSubs(src), [
    { start: 1, end: 2.5, text: 'First' },
    { start: 5, end: 6, text: 'Second' },
  ]);
  assertSameCues(parseSubs('1\n0:00:01,5 --> 0:00:02,25\nShort fraction\n'), [
    { start: 1.5, end: 2.25, text: 'Short fraction' },
  ]);
  assert.deepEqual(parseSubs(''), []);
});

test('clock formats playback time', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(5.9), '0:05');
  assert.equal(clock(65), '1:05');
  assert.equal(clock(3723), '1:02:03');
  assert.equal(clock(-3), '0:00');
  assert.equal(clock(undefined), '0:00');
});
