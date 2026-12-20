import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { matchesMedia } = createRequire(import.meta.url)('../src/media.cjs');
const PHONE = { width: 402, height: 874 };

test('answers width ranges and bounds for the phone', () => {
  assert.equal(matchesMedia('(width < 768px)', PHONE), true);
  assert.equal(matchesMedia('(min-width: 48rem)', PHONE), false);
  assert.equal(matchesMedia('(max-height: 900px)', PHONE), true);
});

test('answers a touch screen without hover', () => {
  assert.equal(matchesMedia('(hover: hover)', PHONE), false);
  assert.equal(matchesMedia('(pointer: coarse)', PHONE), true);
});

test('treats a comma as or, not as negating, and print as never', () => {
  assert.equal(matchesMedia('print, (width < 500px)', PHONE), true);
  assert.equal(matchesMedia('not all and (hover: hover)', PHONE), true);
  assert.equal(matchesMedia('print', PHONE), false);
});
