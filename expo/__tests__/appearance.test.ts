import { describe, expect, test } from 'bun:test';
import { appearanceModes, appearancePalette, appearanceTokens, parseAppearance, legacyColor, buildAppearanceVariants, accentForeground } from '../constants/appearance';
import { palette } from '../constants/theme';
describe('driver appearance', () => {
  test('defaults safely to tactical for absent or malformed storage', () => {
    for (const value of [null, undefined, '', 'invalid', false, {}]) expect(parseAppearance(value)).toBe('tactical');
    for (const mode of appearanceModes) expect(parseAppearance(mode)).toBe(mode);
  });
  test('preserves tactical palette and independent classic canvases', () => {
    expect(appearancePalette('tactical')).toEqual(palette);
    expect(new Set(appearanceModes.map(mode => appearancePalette(mode).void)).size).toBe(3);
    for (const mode of appearanceModes) expect(Object.keys(appearancePalette(mode))).toEqual(Object.keys(palette));
  });
  test('keeps separate emergency, warning, and success colors', () => {
    for (const mode of appearanceModes) {
      const { palette: p, statusColors } = appearanceTokens(mode);
      expect(new Set([p.red, p.yellow, p.green]).size).toBe(3);
      expect(statusColors.emergency).toBe(p.red);
      expect(statusColors.enRoute).toBe(p.green);
    }
  });
  test('tactical literals become black and gold, safety red unaffected', () => {
    expect(legacyColor('tactical', '#051433')).toBe('#141A24');
    expect(legacyColor('tactical', 'rgba(18,104,243,0.18)')).toBe('rgba(216,181,110,0.18)');
    expect(legacyColor('tactical', 'rgba(229,57,53,0.12)')).toBe('rgba(229,57,53,0.12)');
    expect(legacyColor('classic-light', '#051433')).toBe(appearancePalette('classic-light').steel);
    for (const mode of appearanceModes) expect(legacyColor(mode, '#7A1218')).toBe('#7A1218');
  });
  test('per-theme variants do not mutate default theme', () => {
    const variants = buildAppearanceVariants(mode => ({ background: appearancePalette(mode).void }));
    expect(variants.tactical.background).toBe(palette.void);
    expect(variants['classic-light'].background).not.toBe(variants['classic-dark'].background);
  });
  test('solid accents choose high contrast text', () => {
    expect(accentForeground('classic-dark', '#FF7777')).toBe('#000000');
    expect(accentForeground('classic-light', '#B91C1C')).toBe('#FFFFFF');
  });
});
