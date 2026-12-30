import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readingKey } from '../server/format.js';

test('reading key: plain comments get only the pointer and general lines', () => {
  const key = readingKey([{ id: 'a', kind: 'feedback', status: 'pending', comment: 'bigger' }]);
  assert.equal(key.length, 2);
  assert.match(key[0], /leads, not answers/);
  assert.match(key[1], /reply --plan/);
});

test('reading key: one line per note type present, none for absent types', () => {
  const key = readingKey([
    { id: 't', kind: 'tweak', status: 'pending', tweak: { property: 'padding' } },
    { id: 'v', kind: 'voice', status: 'pending', voice: {} },
    { id: 'f', kind: 'feedback', status: 'acknowledged', playhead: { time: 3 } },
    { id: 'r', kind: 'feedback', status: 'pending', reopenedFrom: { status: 'resolved' } },
  ]).join('\n');
  for (const re of [/^tweak:/m, /^voice:/m, /^time \/ in \/ on screen/m, /^reopened/m]) assert.match(key, re);
  for (const re of [/^COPY/m, /^MEASURED/m, /^from critique/m, /^placement/m]) assert.doesNotMatch(key, re);
});

test('reading key: nothing for a list with no open notes', () => {
  assert.deepEqual(readingKey([{ id: 'x', kind: 'tweak', status: 'resolved', tweak: {} }]), []);
  assert.deepEqual(readingKey([]), []);
});
