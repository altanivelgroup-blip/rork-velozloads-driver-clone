import { palette as tactical, shadow as tacticalShadow, glow as tacticalGlow, statusColors as tacticalStatus } from './theme';

export const appearanceModes = ['tactical', 'classic-light', 'classic-dark'] as const;
export type AppearanceMode = typeof appearanceModes[number];
export type Palette = { [K in keyof typeof tactical]: string };
export function parseAppearance(value: unknown): AppearanceMode {
  return appearanceModes.includes(value as AppearanceMode) ? value as AppearanceMode : 'tactical';
}

const light: Palette = {
  ...tactical, ink: '#111827', chrome: '#111827', muted: '#475569', chromeMuted: '#475569',
  void: '#F4F5F7', abyss: '#FFFFFF', asphalt: '#E5E7EB', steel: '#FFFFFF', steelHi: '#F1F3F5',
  glass: '#FFFFFF', glassHi: '#F1F3F5', cloud: '#F1F3F5', hairline: '#CBD0D6', line: '#CBD0D6', hairlineHot: '#64748B',
  blue: '#344152', blueDark: '#202B38', blueSoft: '#E2E8F0', cyan: '#334155', cyanGlow: '#CBD5E1',
  onAccent: '#FFFFFF', statusBlue: '#344152', statusCyan: '#334155',
  green: '#08733D', yellow: '#805500', amber: '#9A4308', purple: '#6741A5', red: '#B91C1C',
};
const dark: Palette = {
  ...tactical, ink: '#F3F4F6', chrome: '#F3F4F6', muted: '#B7C0CC', chromeMuted: '#B7C0CC',
  void: '#111318', abyss: '#191C22', asphalt: '#22262D', steel: '#20242B', steelHi: '#2A3038',
  glass: '#20242B', glassHi: '#2A3038', cloud: '#292E36', hairline: '#505967', line: '#505967', hairlineHot: '#929DAA',
  blue: '#677586', blueDark: '#39434F', blueSoft: '#333B45', cyan: '#C0CAD6', cyanGlow: '#56616E',
  onAccent: '#FFFFFF', statusBlue: '#677586', statusCyan: '#C0CAD6',
  green: '#69D69C', yellow: '#F1C75B', amber: '#F6AF75', purple: '#C2A8F5', red: '#FF7777',
};
export function appearancePalette(mode: AppearanceMode): Palette {
  return mode === 'classic-light' ? light : mode === 'classic-dark' ? dark : tactical;
}
export function appearanceTokens(mode: AppearanceMode) {
  const palette = appearancePalette(mode);
  const statusColors = mode === 'tactical' ? tacticalStatus : {
    enRoute: palette.green, attention: palette.yellow, delivered: palette.purple,
    emergency: palette.red, telemetry: palette.statusCyan, ai: palette.purple,
  };
  const shadow = mode === 'tactical' ? tacticalShadow : { ...tacticalShadow, shadowOpacity: 0.08, shadowRadius: 4, elevation: 1 };
  const glow = mode === 'tactical' ? tacticalGlow : { ...tacticalGlow, shadowOpacity: 0, elevation: 0 };
  return { palette, statusColors, shadow, glow };
}
export function buildAppearanceVariants<T>(factory: (mode: AppearanceMode) => T): Record<AppearanceMode, T> {
  return { tactical: factory('tactical'), 'classic-light': factory('classic-light'), 'classic-dark': factory('classic-dark') };
}
/** Black-and-gold equivalents of the original navy/blue decorative literals. */
const goldHex: Record<string, string> = {
  '#020409': '#0A0C10', '#020610': '#0A0C10', '#04122a': '#10141C', '#051433': '#141A24',
  '#06203f': '#141A24', '#10243b': '#141A24', '#0d1b2c': '#141A24', '#0b1a2b': '#141A24',
  '#0b1426': '#141A24', '#142740': '#1C2330', '#1b2740': '#232B38',
  '#0a2a6e': '#1C2230', '#0e3f9c': '#2B2720', '#0c5dc2': '#3D331F',
  '#083d9d': '#B8944F', '#0e5be0': '#D8B56E', '#1268f3': '#D8B56E',
  '#22d3ee': '#E8C979', '#7fd2ff': '#D8B56E', '#bee7ff': '#E8C979',
  '#c9d7ec': '#C7CCD3', '#b8c7da': '#C7CCD3', '#d8ecff': '#C7CCD3', '#d9e8ff': '#2A2210',
};

function goldColor(color: string): string {
  const normalized = color.toLowerCase();
  if (goldHex[normalized]) return goldHex[normalized];
  const match = normalized.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (!match) return color;
  const [, r, g, b, a] = match.map(Number);
  // Bright blue and cyan accents.
  if (b >= 238 || (r === 34 && g === 211)) return `rgba(216,181,110,${a})`;
  // Navy and blue-black surfaces.
  if (b > r + 5 && b > g && r < 40) return r < 10 ? `rgba(10,12,16,${a})` : `rgba(20,26,36,${a})`;
  return color;
}

/** Translate old decorative surfaces without changing safety colors or photo overlays. */
export function legacyColor(mode: AppearanceMode, color: string): string {
  if (mode === 'tactical') return goldColor(color);
  const p = appearancePalette(mode);
  const normalized = color.toLowerCase();
  const map: Record<string,string> = {
    '#020409': p.void, '#020610': p.void, '#04122a': p.abyss, '#051433': p.steel,
    '#0a2a6e': p.steelHi, '#0e3f9c': p.steelHi, '#0c5dc2': p.steelHi,
    '#0b1426': p.blueDark, '#1b2740': p.blueDark, '#083d9d': p.blueDark,
    '#1268f3': p.blueDark, '#0e5be0': p.blueDark, '#06203f': p.steel,
    '#142740': p.steelHi, '#10243b': p.steel, '#0d1b2c': p.steel, '#0b1a2b': p.steel,
    '#c9d7ec': p.ink, '#b8c7da': p.muted, '#d9e8ff': p.ink, '#bee7ff': p.ink, '#d8ecff': p.ink,
    '#7fd2ff': p.line, '#22d3ee': p.cyan,
  };
  if (map[normalized]) return map[normalized];
  const match = normalized.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (match) {
    const [,r,g,b,a] = match.map(Number);
    if (b > r + 15 && b > g + 7 && r < 80 && g < 100) return mode === 'classic-light' ? `rgba(226,232,240,${a})` : `rgba(48,54,64,${a})`;
    if (b > r + 60 && g > r + 30 && a <= 0.4) return mode === 'classic-light' ? `rgba(71,85,105,${a})` : `rgba(180,190,203,${a})`;
  }
  return color;
}

/** Choose a readable foreground for a solid six-digit accent. */
export function accentForeground(mode: AppearanceMode, background: string): string {
  if (mode === 'tactical' || !/^#[0-9a-f]{6}$/i.test(background)) return '#FFFFFF';
  const channel = (offset: number) => {
    const s = parseInt(background.slice(offset, offset + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.179 ? '#000000' : '#FFFFFF';
}


/** Brighter accent foregrounds for small text on dark cards; the actual
 * severity fills, SOS red, map marks, and operational colors stay unchanged. */
export function readableAccent(mode: AppearanceMode, color: string): string {
  const p = appearancePalette(mode);
  if (mode === 'tactical') {
    const foregrounds: Record<string, string> = {
      [p.blue]: '#E8C979', [p.statusBlue]: '#81B7FF', [p.purple]: '#C6A9FF', [p.green]: '#64E3A7',
      [p.red]: '#FF9A95',
    };
    return foregrounds[color] ?? color;
  }
  return mode === 'classic-dark' && color === p.blue ? '#BBCBDD' : color;
}
