export const palette = {
  /** Legacy dark color preserved for places that need a genuinely dark element (yellow-button text, dark Pill tone, etc.). */
  inkDark: '#0A0C10',
  /** Primary readable text on the tactical dark canvas. (Previously dark; remapped to light chrome so every existing `color: palette.ink` text reads correctly on smoked-glass cards.) */
  ink: '#F4F1EA',
  asphalt: '#10131A',
  // Tactical canvas
  void: '#0A0C10',
  abyss: '#0E1117',
  steel: '#141A24',
  steelHi: '#1C2330',
  // Smoked glass surfaces
  glass: 'rgba(20,26,36,0.72)',
  glassHi: 'rgba(28,35,48,0.76)',
  // Borders / hairlines
  hairline: 'rgba(216,181,110,0.28)',
  hairlineHot: 'rgba(232,201,121,0.45)',
  /** Legacy line color now resolves to a translucent hairline so borders/separators look right on dark glass. */
  line: 'rgba(216,181,110,0.30)',
  // Operational accents
  blue: '#D8B56E',
  blueDark: '#B8944F',
  /** Soft blue tint that reads as a translucent operational chip on the dark canvas. */
  blueSoft: 'rgba(216,181,110,0.16)',
  cyan: '#E8C979',
  cyanGlow: 'rgba(232,201,121,0.35)',
  // Neutral palette
  white: '#FFFFFF',
  /** Legacy "cloud" remapped to translucent steel so input fields and light surfaces feel like smoked glass. */
  cloud: 'rgba(28,35,48,0.7)',
  /** Readable muted text on the tactical dark canvas. */
  muted: '#C7CCD3',
  // Operational severity
  green: '#18B26B',
  yellow: '#F5B82E',
  amber: '#FB923C',
  purple: '#7C3AED',
  red: '#E53935',
  black: '#05070A',
  /** Text and icons on a solid brand-accent fill (dark on gold). */
  onAccent: '#0A0C10',
  // Status hues for GPS, tracking, shipment and duty states. Not brand colors: keep them.
  statusBlue: '#1268F3',
  statusCyan: '#22D3EE',
  // Light text on dark canvas (kept for explicit semantic use)
  chrome: '#F4F1EA',
  chromeMuted: '#C7CCD3',
} as const;

export const statusColors = {
  enRoute: palette.green,
  attention: palette.yellow,
  delivered: palette.purple,
  emergency: palette.red,
  telemetry: palette.statusCyan,
  ai: palette.purple,
} as const;

export const shadow = {
  shadowColor: '#000000',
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
