import test from 'node:test';
import assert from 'node:assert/strict';
import { OPERATING_TYPES, COMPENSATION_TYPES, parseDriverClassification, legacyCarrierTypeFor } from '../utils/driverClassification.ts';
test('all operating and compensation types are independently selectable', () => {
  for (const operatingType of OPERATING_TYPES) for (const compensationType of COMPENSATION_TYPES)
    assert.deepEqual(parseDriverClassification({ operatingType, compensationType }), { operatingType, compensationType });
});
test('legacy existing profile is not silently assigned a classification', () => {
  assert.equal(parseDriverClassification(undefined), null);
  assert.equal(parseDriverClassification({ carrierType: 'Owner Operator' }), null);
});
test('unselected and invalid inputs are rejected before account creation', () => {
  for (const value of [{}, { operatingType: '', compensationType: 'employee' }, { operatingType: 'company_driver', compensationType: 'invalid' }, null])
    assert.equal(parseDriverClassification(value), null);
});
test('self-reported fields cannot include approval or authority properties', () => {
  assert.deepEqual(parseDriverClassification({ operatingType: 'leased_on', compensationType: 'independent_contractor', documentApproval: { status: 'approved' }, companyId: 'another' }),
    { operatingType: 'leased_on', compensationType: 'independent_contractor' });
});
test('legacy carrier type keeps existing own-authority Fleet and Owner Operator options', () => {
  assert.equal(legacyCarrierTypeFor('own_authority', 'Fleet'), 'Fleet');
  assert.equal(legacyCarrierTypeFor('own_authority', 'Owner Operator'), 'Owner Operator');
  assert.equal(legacyCarrierTypeFor('leased_on', 'Fleet'), 'Owner Operator');
  assert.equal(legacyCarrierTypeFor('company_driver', 'Owner Operator'), 'Fleet');
});
