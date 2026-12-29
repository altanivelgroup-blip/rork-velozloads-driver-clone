import { describe, expect, test } from 'vitest';
import { evidenceCaseCounts } from '@/services/evidenceCompletion';

describe('evidence case completion', () => {
  test('does not send client workflow metadata to the rules-protected case', () => {
    expect(evidenceCaseCounts({ photoCount: 2, damageCount: 0, cargoWorkflow: 'freight' }))
      .toEqual({ photoCount: 2, damageCount: 0 });
  });
  test('keeps invalid or unexpected fields out of the case', () => {
    expect(evidenceCaseCounts({ photoCount: -1, damageCount: '2', driverId: 'other' })).toEqual({});
  });
});
