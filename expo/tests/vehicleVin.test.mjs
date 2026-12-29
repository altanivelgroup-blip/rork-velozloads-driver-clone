import test from 'node:test';
import assert from 'node:assert/strict';
import { vinFromBarcode, vinCandidatesFromOcr, windshieldCrop } from '../utils/vehicleVin.ts';

test('reads complete VINs and common barcode framing', () => {
  const vin = '1HGCM82633A004352';
  for (const raw of [vin, vin.toLowerCase(), '*' + vin + '*', 'VIN: ' + vin]) {
    assert.equal(vinFromBarcode(raw), vin);
  }
});
test('rejects damaged, incomplete or combined barcode data', () => {
  for (const raw of ['1HGCM82643A004352', '1HGCM82633A00435', '1HGCM82633A004352 EXTRA', null]) {
    assert.equal(vinFromBarcode(raw), null);
  }
});
test('OCR preserves exact checksum-valid matches without guessing', () => {
  assert.ok(vinCandidatesFromOcr(['1HGCM82633A004352']).includes('1HGCM82633A004352'));
  assert.deepEqual(vinCandidatesFromOcr(['1HGCM82633A00435?']), []);
});

test('centers windshield crop within captured image', () => {
  const crop = windshieldCrop(1200, 1600);
  assert.deepEqual(crop, { originX: 84, originY: 560, width: 1032, height: 480 });
  assert.equal(windshieldCrop(0, 1600), null);
  assert.equal(windshieldCrop(NaN, 1600), null);
});
