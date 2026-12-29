import test from 'node:test';
import assert from 'node:assert/strict';
import { signatureStrokePath } from '../utils/signatureStroke.ts';

test('empty, dot and straight strokes remain visible', () => {
  assert.equal(signatureStrokePath([]), '');
  assert.equal(signatureStrokePath([{x: 2, y: 3}]), 'M 2 3 l 0.1 0');
  assert.equal(signatureStrokePath([{x: 2, y: 3}, {x: 9, y: 8}]), 'M 2 3 L 9 8');
});
test('curves pass through sampled points and end at the last point', () => {
  const path = signatureStrokePath([{x: 0, y: 0}, {x: 10, y: 20}, {x: 20, y: 0}]);
  assert.ok(path.startsWith('M 0 0 C '));
  assert.ok(path.includes(' 10 20 C '));
  assert.ok(path.endsWith(' 20 0'));
});
test('sharp reversals retain their turning point', () => {
  const path = signatureStrokePath([{x: 0, y: 0}, {x: 10, y: 0}, {x: 0, y: 0}]);
  assert.ok(path.includes(' 10 0 C 10 0 '));
});
