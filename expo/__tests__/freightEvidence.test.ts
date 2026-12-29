import { describe, expect, test } from 'vitest';
import { buildReadinessInput, computeReadiness, isFreightShipment, slotsForPhase } from '@/utils/evidence';

const empty = () => buildReadinessInput('pickup', [], undefined, { hasVehicles: false });

describe('freight evidence', () => {
  test('recognizes current and legacy freight modes while retaining auto defaults', () => {
    expect(isFreightShipment({ transportMode: 'FREIGHT', cargoType: 'general' })).toBe(true);
    expect(isFreightShipment({ transportType: 'freight' })).toBe(true);
    expect(isFreightShipment({ cargoType: 'freight' })).toBe(true);
    expect(isFreightShipment({ transportMode: 'auto', cargoType: 'general' })).toBe(false);
    expect(isFreightShipment({})).toBe(false);
  });
  test.each(['pickup', 'delivery'] as const)('%s requires one cargo photo with an optional detail', (phase) => {
    expect(slotsForPhase(phase, true).map(s => s.key)).toEqual(['cargo', 'cargoDetail']);
    expect(computeReadiness(phase, empty(), true).missing).toEqual(['Cargo photo']);
    const input = { ...empty(), capturedSlots: new Set(['cargo']) };
    expect(computeReadiness(phase, input, true).complete).toBe(true);
    expect(computeReadiness(phase, { ...input, capturedSlots: new Set(['cargo', 'cargoDetail']) }, true).complete).toBe(true);
    expect(computeReadiness(phase, { ...input, capturedSlots: new Set(['cargoDetail']) }, true).complete).toBe(false);
  });
  test('auto still requires vehicle photos and odometer', () => {
    const readiness = computeReadiness('pickup', empty());
    expect(readiness.missing).toContain('Front photo');
    expect(readiness.missing).toContain('Odometer reading');
    expect(readiness.complete).toBe(false);
  });
});
