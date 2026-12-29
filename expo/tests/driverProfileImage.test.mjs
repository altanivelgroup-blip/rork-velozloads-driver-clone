import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDriverProfileImage, profileImageResize, MAX_PROFILE_IMAGE_URI_LENGTH } from '../utils/driverProfileImage.ts';

const photo = { kind: 'photo', uri: 'data:image/jpeg;base64,/9j/AA==' };
const logo = { kind: 'logo', uri: 'data:image/png;base64,iVBORw0KGgo=' };

test('accepts a bounded JPEG photo and PNG logo', () => {
  assert.deepEqual(parseDriverProfileImage(photo), photo);
  assert.deepEqual(parseDriverProfileImage(logo), logo);
});
test('legacy or removed images fall back to initials', () => {
  for (const value of [null, undefined, {}, '', { kind: 'photo', uri: '' }]) assert.equal(parseDriverProfileImage(value), null);
});
test('rejects external, SVG, invalid kind and mismatched data', () => {
  for (const value of [
    { kind: 'photo', uri: 'https://example.com/photo.jpg' },
    { kind: 'logo', uri: 'data:image/svg+xml;base64,PHN2Zz4=' },
    { ...photo, kind: 'verified' },
    { ...photo, uri: 'data:image/png;base64,/9j/AA==' },
    { ...photo, uri: 'data:image/jpeg;base64,/9j/<x>' },
  ]) assert.equal(parseDriverProfileImage(value), null);
});
test('oversize image cannot be persisted as thumbnail', () => {
  assert.equal(parseDriverProfileImage({kind:'photo', uri:'data:image/jpeg;base64,/9j/' + 'A'.repeat(MAX_PROFILE_IMAGE_URI_LENGTH)}), null);
});
test('resizing preserves landscape and portrait proportions, never upscales', () => {
  assert.deepEqual(profileImageResize(1200, 600, 256), {width:256});
  assert.deepEqual(profileImageResize(600, 1200, 256), {height:256});
  assert.deepEqual(profileImageResize(50, 30, 256), {width:50});
});
test('rejects unsupported dimensions before image manipulation', () => {
  for (const [w,h] of [[0,200],[200,-1],[Infinity,20],[10000,10000]]) assert.throws(() => profileImageResize(w,h,256));
});
