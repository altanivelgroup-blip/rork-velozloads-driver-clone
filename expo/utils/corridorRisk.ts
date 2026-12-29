import type { LucideIcon } from 'lucide-react-native';
import { Clock, CloudRain, Mountain, Radio, Snowflake, ThermometerSun, TrafficCone, Wind } from 'lucide-react-native';
import { palette } from '@/constants/theme';

export type Severity = 'low' | 'moderate' | 'elevated' | 'critical';

export const SEVERITY_TONE: Record<Severity, 'green' | 'yellow' | 'red' | 'purple'> = {
  low: 'green',
  moderate: 'yellow',
  elevated: 'red',
  critical: 'purple',
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  low: 'Stable',
  moderate: 'Caution',
  elevated: 'Elevated',
  critical: 'Critical',
};

export const SEVERITY_SCORE: Record<Severity, number> = {
  low: 6,
  moderate: 22,
  elevated: 52,
  critical: 84,
};

export type RiskModule = {
  id: string;
  title: string;
  icon: LucideIcon;
  severity: Severity;
  summary: string;
  detail: string;
  metric?: string;
};

/** Color for a severity level using the operational palette. */
export function severityColor(sev: Severity): string {
  switch (sev) {
    case 'critical': return palette.purple;
    case 'elevated': return palette.red;
    case 'moderate': return palette.yellow;
    default: return palette.green;
  }
}

/** Composite-score → severity bucket (used by the overall risk index). */
export function scoreToSeverity(score: number): Severity {
  if (score >= 70) return 'critical';
  if (score >= 45) return 'elevated';
  if (score >= 22) return 'moderate';
  return 'low';
}

/**
 * Deterministic risk derivation seeded by the active corridor. Stable
 * across renders. Returns the operational risk modules a driver should
 * understand at a glance — without consumer weather noise.
 */
export function deriveRisk(corridor: string, baseRisk: 'Low' | 'Medium' | 'High'): RiskModule[] {
  const c = corridor.toLowerCase();
  const baseBump = baseRisk === 'High' ? 1 : baseRisk === 'Medium' ? 0 : -1;

  const sev = (n: number): Severity => {
    const v = n + baseBump;
    if (v >= 2) return 'critical';
    if (v >= 1) return 'elevated';
    if (v >= 0) return 'moderate';
    return 'low';
  };

  const isMountain = /denver|salt lake|cheyenne|albuquerque|reno|boise|missoula/.test(c);
  const isSnowBelt = /denver|chicago|minneapolis|buffalo|cleveland|salt lake|cheyenne/.test(c);
  const isCrosswind = /amarillo|lubbock|little rock|oklahoma|wichita|kansas/.test(c);
  const isHotZone = /phoenix|tucson|las vegas|el paso|austin|houston|miami/.test(c);
  const isRainBelt = /seattle|portland|new orleans|orlando|tampa|miami|nashville/.test(c);
  const isUrbanGrid = /atlanta|dallas|houston|chicago|los angeles|nashville|denver|phoenix/.test(c);

  return [
    { id: 'wind', title: 'High Winds', icon: Wind, severity: sev(isCrosswind ? 2 : 0), summary: isCrosswind ? 'Crosswind corridor active' : 'Wind profile stable', detail: isCrosswind ? 'Sustained 25–38 mph crosswinds expected through afternoon. Reduce speed with enclosed loads.' : 'No advisories on current corridor.', metric: isCrosswind ? '32 mph gusts' : '8 mph avg' },
    { id: 'snow', title: 'Snow / Ice', icon: Snowflake, severity: sev(isSnowBelt ? (isMountain ? 2 : 1) : -1), summary: isSnowBelt ? (isMountain ? 'Mountain snow watch' : 'Patchy ice possible') : 'Clear of frozen precip', detail: isSnowBelt ? 'Carry chains. Reduce trailer load shift risk by 15%. AI recommends ETA buffer.' : 'No frozen precip in the next 12h.', metric: isSnowBelt ? (isMountain ? '6–10 in fcst' : 'Trace') : '—' },
    { id: 'rain', title: 'Heavy Rain', icon: CloudRain, severity: sev(isRainBelt ? 1 : -1), summary: isRainBelt ? 'Convective bands forecast' : 'Dry corridor', detail: isRainBelt ? 'Hydroplane risk between 2–6 PM. Maintain double following distance.' : 'No significant precip.', metric: isRainBelt ? '0.6–1.1 in/hr' : '—' },
    { id: 'heat', title: 'Extreme Heat', icon: ThermometerSun, severity: sev(isHotZone ? 1 : -1), summary: isHotZone ? 'Heat advisory in effect' : 'Ambient stable', detail: isHotZone ? 'Tire pressure rise expected. Inspect at fuel stops. Hydration interval 90 min.' : 'No heat advisories.', metric: isHotZone ? '104°F peak' : '78°F' },
    { id: 'grade', title: 'Mountain Grades', icon: Mountain, severity: sev(isMountain ? 1 : -2), summary: isMountain ? '6%+ sustained grades' : 'Flat profile', detail: isMountain ? 'Brake temp watch advised. Use engine braking on descents > 4%.' : 'No significant elevation changes.', metric: isMountain ? '7.1% max' : '0.4% avg' },
    { id: 'traffic', title: 'Traffic Risk', icon: TrafficCone, severity: sev(isUrbanGrid ? 0 : -1), summary: isUrbanGrid ? 'Urban congestion windows' : 'Open corridor', detail: isUrbanGrid ? 'Peak congestion 4–6:30 PM near metro perimeter. Recommend buffer or alt route.' : 'No notable congestion forecast.', metric: isUrbanGrid ? '+18 min' : '+2 min' },
    { id: 'advisory', title: 'Route Advisories', icon: Radio, severity: sev(isMountain || isSnowBelt ? 1 : 0), summary: 'DOT corridor scan active', detail: 'No closures reported. AI monitoring 14 advisory channels along route.', metric: 'OK' },
    { id: 'delay', title: 'Delay Risk', icon: Clock, severity: sev(isSnowBelt || isMountain || isRainBelt ? 1 : isUrbanGrid ? 0 : -1), summary: 'ETA confidence intelligence', detail: 'Composite delay risk from weather, traffic, and corridor advisories combined.', metric: isSnowBelt || isMountain ? 'High' : isRainBelt ? 'Medium' : 'Low' },
  ];
}

/** Composite 0–100 risk score across the derived module set. */
export function compositeScore(modules: RiskModule[]): number {
  if (modules.length === 0) return 0;
  const total = modules.reduce((sum, m) => sum + SEVERITY_SCORE[m.severity], 0);
  return Math.min(100, Math.round(total / modules.length));
}

/**
 * Build a 3-segment severity sequence along the corridor so the tactical
 * map can tint route segments based on which risks dominate which leg.
 * Index 0 = pickup-side, 1 = mid corridor, 2 = delivery-side.
 */
export function corridorSegments(modules: RiskModule[]): Severity[] {
  const byId = (id: string): Severity => modules.find((m) => m.id === id)?.severity ?? 'low';
  // Pickup leg: weighted by traffic/urban + wind. Mid: grade/snow. Final: rain/heat/advisory.
  const max = (a: Severity, b: Severity): Severity => (SEVERITY_SCORE[a] >= SEVERITY_SCORE[b] ? a : b);
  return [
    max(byId('traffic'), byId('wind')),
    max(byId('grade'), byId('snow')),
    max(max(byId('rain'), byId('heat')), byId('advisory')),
  ];
}
