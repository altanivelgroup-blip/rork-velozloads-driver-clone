import { describe, expect, mock, test } from 'bun:test';

// react-native-svg destructures Touchable.Mixin at import time and fails under
// bun with the mocked react-native — mock the lucide icon chain explicitly.
mock.module('lucide-react-native', () => {
  const mod: Record<string, unknown> = { default: 'Icon' };
  for (const name of [
    'Clock', 'CloudRain', 'Mountain', 'Radio', 'Snowflake', 'ThermometerSun', 'TrafficCone', 'Wind',
  ]) {
    mod[name] = 'Icon';
  }
  return mod;
});

const { computeEarnings, computeRiskImpact } = await import('@/utils/earnings');

/**
 * Zero-state tests: when the authenticated driver has no active shipment,
 * earnings, miles, fuel, tolls, and weekly estimates must all be zero —
 * no fabricated demo values, no fallback corridor, no mock payout.
 */
describe('zero-state: no active shipment', () => {
  test('computeEarnings returns all zeros with no shipment', () => {
    const earnings = computeEarnings(null, null);
    expect(earnings.payout).toBe(0);
    expect(earnings.fuel).toBe(0);
    expect(earnings.tolls).toBe(0);
    expect(earnings.net).toBe(0);
    expect(earnings.loadedMiles).toBe(0);
    expect(earnings.deadheadMiles).toBe(0);
    expect(earnings.weeklyEstimate).toBe(0);
    expect(earnings.hasShipment).toBe(false);
  });

  test('computeEarnings with undefined shipment also returns zeros', () => {
    const earnings = computeEarnings(undefined, undefined);
    expect(earnings.payout).toBe(0);
    expect(earnings.fuel).toBe(0);
    expect(earnings.hasShipment).toBe(false);
  });

  test('computeRiskImpact uses Low baseline with no shipment (not Medium)', () => {
    const risk = computeRiskImpact(null);
    // With no shipment, baseRisk defaults to 'Low' so the corridor
    // severity should be low/moderate — never elevated from a fake corridor.
    expect(risk.delayMinutes).toBeLessThanOrEqual(22);
  });

  test('computeEarnings does not fabricate $1850 demo payout', () => {
    const earnings = computeEarnings(null, null);
    // The old fallback was $1850 — must never appear with no shipment.
    expect(earnings.payout).not.toBe(1850);
    expect(earnings.net).not.toBe(1850);
  });

  test('computeEarnings does not fabricate 674 loaded miles', () => {
    const earnings = computeEarnings(null, null);
    // The old fallback was 674 miles — must never appear with no shipment.
    expect(earnings.loadedMiles).not.toBe(674);
  });

  test('computeEarnings with a real shipment still computes correctly', () => {
    const shipment = {
      id: 'VL-TEST-1',
      driverId: 'test-uid',
      status: 'En Route',
      origin: { city: 'Albuquerque', state: 'NM' },
      destination: { city: 'Denver', state: 'CO' },
      payout: 1200,
      miles: 450,
      fuelEstimate: 180,
      tolls: 25,
    } as any;
    const earnings = computeEarnings(shipment, null);
    expect(earnings.hasShipment).toBe(true);
    expect(earnings.payout).toBe(1200);
    expect(earnings.loadedMiles).toBe(450);
    expect(earnings.net).toBe(1200 - 180 - 25);
  });
});
