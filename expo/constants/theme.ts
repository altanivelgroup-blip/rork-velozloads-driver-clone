export const palette = {
  /** Legacy dark color preserved for places that need a genuinely dark element (yellow-button text, dark Pill tone, etc.). */
  inkDark: '#07111F',
  /** Primary readable text on the tactical dark canvas. (Previously dark; remapped to light chrome so every existing `color: palette.ink` text reads correctly on smoked-glass cards.) */
  ink: '#E8EEF8',
  asphalt: '#101820',
  // Tactical canvas
  void: '#04080F',
  abyss: '#070C16',
  steel: '#0F1A2E',
  steelHi: '#152340',
  // Smoked glass surfaces
  glass: 'rgba(16,28,52,0.55)',
  glassHi: 'rgba(28,48,86,0.6)',
  // Borders / hairlines
  hairline: 'rgba(120,170,255,0.30)',
  hairlineHot: 'rgba(34,211,238,0.35)',
  /** Legacy line color now resolves to a translucent hairline so borders/separators look right on dark glass. */
  line: 'rgba(120,170,255,0.32)',
  // Operational accents
  blue: '#1268F3',
  blueDark: '#083D9D',
  /** Soft blue tint that reads as a translucent operational chip on the dark canvas. */
  blueSoft: 'rgba(18,104,243,0.18)',
  cyan: '#22D3EE',
  cyanGlow: 'rgba(34,211,238,0.35)',
  // Neutral palette
  white: '#FFFFFF',
  /** Legacy "cloud" remapped to translucent steel so input fields and light surfaces feel like smoked glass. */
  cloud: 'rgba(20,32,58,0.6)',
  /** Readable muted text on the tactical dark canvas. */
  muted: '#B1C2DA',
  // Operational severity
  green: '#18B26B',
  yellow: '#F5B82E',
  amber: '#FB923C',
  purple: '#7C3AED',
  red: '#E53935',
  black: '#05070A',
  // Light text on dark canvas (kept for explicit semantic use)
  chrome: '#E8EEF8',
  chromeMuted: '#B1C2DA',
} as const;

export const statusColors = {
  enRoute: palette.green,
  attention: palette.yellow,
  delivered: palette.purple,
  emergency: palette.red,
  telemetry: palette.cyan,
  ai: palette.purple,
} as const;

export const shadow = {
  shadowColor: '#000814',
  shadowOffset: { width: 0, height: 7 },
  shadowOpacity: 0.28,
  shadowRadius: 12,
  elevation: 4,
} as const;

/** Cinematic glow used on hero / AI / telemetry surfaces. */
export const glow = {
  shadowColor: palette.blue,
  shadowOffset: { width: 0, height: 0 },
  shadowOpacity: 0.28,
  shadowRadius: 10,
  elevation: 4,
} as const;
