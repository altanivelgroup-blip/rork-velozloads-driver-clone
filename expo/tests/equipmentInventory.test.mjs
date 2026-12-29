import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyInventory, upsertUnit, validateUnit, readInventory } from '../utils/equipmentInventory.ts';
const trailer = { id: 't1', kind: 'trailer', unitNumber: 'T1', make: '', model: '', vin: '', plate: '', trailerType: 'Open Car Hauler', carCapacity: 9 };
test('open hauler supports nine cars and enclosed rejects four', () => {
  assert.equal(validateUnit(trailer), null);
  assert.ok(validateUnit({ ...trailer, trailerType: 'Auto Enclosed', carCapacity: 4 }));
});
test('editing one unit retains other units', () => {
  const a = upsertUnit(emptyInventory(), trailer);
  const b = upsertUnit(a, { ...trailer, id: 't2', unitNumber: 'T2' });
  const c = upsertUnit(b, { ...trailer, carCapacity: 3 });
  assert.equal(c.trailers.length, 2);
  assert.equal(c.trailers.find(x => x.id === 't1').carCapacity, 3);
});
test('invalid VIN rejected and missing inventory defaults empty', () => {
  assert.ok(validateUnit({ ...trailer, vin: 'BAD' }));
  assert.deepEqual(readInventory(null), emptyInventory());
});
