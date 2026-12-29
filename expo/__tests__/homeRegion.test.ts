import { describe, expect, test } from 'bun:test';
import { US_HOME_STATES, normalizeHomeState, regionForHomeState } from '../utils/homeRegion';

describe('home-state network geography', () => {
  test('maps every state and DC once into four regions', () => {
    expect(US_HOME_STATES).toHaveLength(51);
    expect(new Set(US_HOME_STATES.map((state) => state.code)).size).toBe(51);
    for (const [region, count] of Object.entries({ northeast: 9, midwest: 12, south: 17, west: 13 })) {
      expect(US_HOME_STATES.filter((state) => state.region === region)).toHaveLength(count);
    }
    for (const state of US_HOME_STATES) {
      expect(normalizeHomeState(' ' + state.code.toLowerCase() + ' ')).toBe(state.code);
      expect(regionForHomeState(state.code)).toBe(state.region);
    }
  });
  test('rejects missing and unsupported states rather than guessing a region', () => {
    for (const value of ['', null, undefined, 'PR', 'XX', 'California', 1]) {
      expect(normalizeHomeState(value)).toBeNull();
      expect(regionForHomeState(value)).toBeNull();
    }
  });
  test('includes Nevada, Alaska and Hawaii in West and DC in South', () => {
    for (const state of ['NV', 'AK', 'HI']) expect(regionForHomeState(state)).toBe('west');
    expect(regionForHomeState('DC')).toBe('south');
  });
});
