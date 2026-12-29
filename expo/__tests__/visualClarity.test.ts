import { describe, expect, test } from 'bun:test';
import { appearanceModes, appearancePalette, appearanceTokens, readableAccent } from '../constants/appearance';

function luminance(hex: string) {
  const channels = [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(a: string, b: string) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
describe('visual clarity', () => {
  test('neutral text exceeds 4.5:1 on solid card backgrounds in each theme', () => {
    for (const mode of appearanceModes) {
      const p = appearancePalette(mode);
      for (const fg of [p.ink, p.muted, p.chromeMuted]) {
        for (const bg of [p.void, p.steel, p.steelHi]) {
          expect(contrast(fg, bg) >= 4.5).toBe(true);
        }
      }
    }
  });
  test('readable accent labels on dark solid card backgrounds', () => {
    for (const mode of ['tactical', 'classic-dark'] as const) {
      const p = appearancePalette(mode);
      for (const accent of [p.blue, p.green, p.red, p.purple, p.yellow, p.cyan]) {
        expect(contrast(readableAccent(mode, accent), p.steelHi) >= 4.5).toBe(true);
      }
    }
  });
  test('does not change emergency fill or arbitrary data colors', () => {
    expect(appearanceTokens('tactical').statusColors.emergency).toBe('#E53935');
    expect(appearanceTokens('classic-light').statusColors.emergency).toBe('#B91C1C');
    expect(appearanceTokens('classic-dark').statusColors.emergency).toBe('#FF7777');
    expect(readableAccent('tactical', '#123456')).toBe('#123456');
    expect(readableAccent('classic-light', '#B91C1C')).toBe('#B91C1C');
  });
});
