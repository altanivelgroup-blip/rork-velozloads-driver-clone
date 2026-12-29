import type { LucideIcon } from 'lucide-react-native';
import {
  AlertOctagon,
  Ambulance,
  BatteryWarning,
  CloudLightning,
  Cog,
  Container,
  Disc3,
  Fuel,
  KeyRound,
  LifeBuoy,
  ShieldAlert,
  Siren,
  Truck,
} from 'lucide-react-native';

/**
 * VelozLoads Driver — GPS Phase 3: AI Emergency Command intelligence.
 *
 * Pure, deterministic logic that powers the AI emergency intake. It turns the
 * automatically-gathered operational context (driver, vehicle, shipment, GPS,
 * speed, heading, route phase, ETA, distance, weather, risk) plus the driver's
 * minimal selections (type / severity / safe-unsafe) into a fully prepared
 * incident: title, description, severity + risk scores, recommended actions,
 * vendor recommendations, escalation recommendation, nearby support POIs, and
 * billing state. No network, no React — safe to unit-test and reuse anywhere.
 */

export type EmergencySeverity = 'low' | 'high' | 'critical';

/** Top-level routing of an emergency: life-safety vs. roadside/cargo support. */
export type EmergencyCategory = 'medical_police_emergency' | 'mechanical_cargo_emergency';

/** Priority HQ uses to triage the incident queue. */
export type EmergencyPriority = 'critical' | 'high' | 'medium';

/** Driver intake answers captured before activation. */
export type IntakeAnswers = {
  safeLocation: 'yes' | 'no' | null;
  injured: 'yes' | 'no' | null;
  loadSecure: 'yes' | 'no' | 'unsure' | null;
  canMove: 'yes' | 'no' | 'unsure' | null;
};

export type EmergencyTypeId =
  | 'tire-blowout'
  | 'mechanical-failure'
  | 'engine-failure'
  | 'transmission-failure'
  | 'fuel-delivery'
  | 'lockout'
  | 'accident'
  | 'cargo-shift'
  | 'trailer-failure'
  | 'medical'
  | 'weather'
  | 'law-enforcement'
  | 'other';

export type VendorType =
  | 'tire'
  | 'mobile-repair'
  | 'tow'
  | 'fuel'
  | 'locksmith'
  | 'medical'
  | 'heavy-recovery'
  | 'dispatch';

export type EmergencyType = {
  id: EmergencyTypeId;
  label: string;
  icon: LucideIcon;
  /** Pre-filled severity the AI proposes; driver can still override. */
  defaultSeverity: EmergencySeverity;
  /** Primary vendor class the AI dispatches for this incident. */
  vendorType: VendorType;
  /** One-line operational framing shown under the selector. */
  blurb: string;
};

/** Canonical emergency catalog surfaced in the AI intake selector. */
export const EMERGENCY_TYPES: EmergencyType[] = [
  { id: 'tire-blowout', label: 'Tire Blowout', icon: Disc3, defaultSeverity: 'high', vendorType: 'tire', blurb: 'Roadside tire service + safe staging' },
  { id: 'mechanical-failure', label: 'Mechanical Failure', icon: Cog, defaultSeverity: 'high', vendorType: 'mobile-repair', blurb: 'Mobile repair or tow assessment' },
  { id: 'engine-failure', label: 'Engine Failure', icon: AlertOctagon, defaultSeverity: 'critical', vendorType: 'tow', blurb: 'Likely tow + shop diagnostics' },
  { id: 'transmission-failure', label: 'Transmission Failure', icon: Cog, defaultSeverity: 'critical', vendorType: 'tow', blurb: 'Drivetrain fault — tow recommended' },
  { id: 'fuel-delivery', label: 'Fuel Delivery', icon: Fuel, defaultSeverity: 'low', vendorType: 'fuel', blurb: 'Emergency fuel drop to your position' },
  { id: 'lockout', label: 'Lockout', icon: KeyRound, defaultSeverity: 'low', vendorType: 'locksmith', blurb: 'Cab / trailer lockout assistance' },
  { id: 'accident', label: 'Accident', icon: ShieldAlert, defaultSeverity: 'critical', vendorType: 'heavy-recovery', blurb: 'Scene safety, recovery & claims' },
  { id: 'cargo-shift', label: 'Cargo Shift', icon: Container, defaultSeverity: 'high', vendorType: 'heavy-recovery', blurb: 'Load re-secure & stability check' },
  { id: 'trailer-failure', label: 'Trailer Failure', icon: Truck, defaultSeverity: 'high', vendorType: 'mobile-repair', blurb: 'Trailer / coupling / brake fault' },
  { id: 'medical', label: 'Medical Emergency', icon: Ambulance, defaultSeverity: 'critical', vendorType: 'medical', blurb: 'Immediate medical escalation' },
  { id: 'weather', label: 'Weather Emergency', icon: CloudLightning, defaultSeverity: 'high', vendorType: 'dispatch', blurb: 'Shelter routing & corridor hold' },
  { id: 'law-enforcement', label: 'Law Enforcement', icon: Siren, defaultSeverity: 'high', vendorType: 'dispatch', blurb: 'Inspection / interaction support' },
  { id: 'other', label: 'Other', icon: LifeBuoy, defaultSeverity: 'high', vendorType: 'dispatch', blurb: 'Describe the situation for HQ' },
];

export function getEmergencyType(id: EmergencyTypeId): EmergencyType {
  return EMERGENCY_TYPES.find((t) => t.id === id) ?? EMERGENCY_TYPES[EMERGENCY_TYPES.length - 1];
}

export const SEVERITY_LABEL: Record<EmergencySeverity, string> = {
  low: 'Low',
  high: 'High',
  critical: 'Critical',
};

export const SEVERITY_TONE: Record<EmergencySeverity, 'green' | 'yellow' | 'red'> = {
  low: 'green',
  high: 'yellow',
  critical: 'red',
};

/** Inputs the AI engine reasons over — auto-gathered context + driver intent. */
export type IntakeInput = {
  typeId: EmergencyTypeId;
  severity: EmergencySeverity;
  /** Driver-reported safety. Unsafe always escalates risk + response. */
  safe: boolean;
  notes?: string | null;
  gps?: { lat: number; lng: number } | null;
  speedMph?: number | null;
  heading?: number | null;
  routePhase?: string | null;
  loaded?: boolean;
  driverName?: string | null;
  truck?: string | null;
  trailer?: string | null;
  shipmentId?: string | null;
  affectedShipmentIds?: string[];
  shipmentStatus?: string | null;
  originLabel?: string | null;
  destinationLabel?: string | null;
  remainingMiles?: number | null;
  etaMinutes?: number | null;
  weather?: string | null;
  riskLevel?: 'Low' | 'Medium' | 'High' | null;
  roadClass?: string | null;
};

export type VendorRecommendation = {
  type: VendorType;
  label: string;
  note: string;
};

export type EmergencyIntelligence = {
  title: string;
  description: string;
  severityScore: number; // 0-100
  riskScore: number; // 0-100
  driverStatus: string;
  shipmentStatus: string;
  recommendedActions: string[];
  vendorRecommendations: VendorRecommendation[];
  escalationRecommendation: string;
};

function severityBase(sev: EmergencySeverity): number {
  return sev === 'critical' ? 78 : sev === 'high' ? 50 : 22;
}

/** Compute a 0-100 severity score from intent + context. Deterministic. */
export function computeSeverityScore(input: IntakeInput): number {
  let score = severityBase(input.severity);
  if (!input.safe) score += 18;
  if (input.loaded) score += 6;
  if (input.typeId === 'medical' || input.typeId === 'accident') score += 12;
  const movingFast = (input.speedMph ?? 0) > 5;
  if (movingFast && !input.safe) score += 6;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/** Compute a 0-100 corridor/operational risk score. Deterministic. */
export function computeRiskScore(input: IntakeInput): number {
  let score = 14;
  if (input.riskLevel === 'High') score += 34;
  else if (input.riskLevel === 'Medium') score += 18;
  if (input.typeId === 'weather') score += 20;
  if (!input.safe) score += 22;
  if (input.loaded) score += 10;
  if ((input.remainingMiles ?? 0) > 250) score += 8;
  const w = (input.weather ?? '').toLowerCase();
  if (/storm|snow|ice|flood|wind|fog/.test(w)) score += 12;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function vendorRecs(input: IntakeInput): VendorRecommendation[] {
  const t = getEmergencyType(input.typeId);
  const recs: VendorRecommendation[] = [];
  switch (input.typeId) {
    case 'tire-blowout':
      recs.push({ type: 'tire', label: 'Mobile Tire Service', note: 'Dispatch nearest commercial tire vendor with matching size.' });
      recs.push({ type: 'tow', label: 'Standby Tow', note: 'Pre-stage tow if rim/axle damage is found.' });
      break;
    case 'mechanical-failure':
    case 'trailer-failure':
      recs.push({ type: 'mobile-repair', label: 'Mobile Repair Unit', note: 'On-site diagnostics before committing to a tow.' });
      recs.push({ type: 'tow', label: 'Tow Service', note: 'Escalate to tow if not field-repairable.' });
      break;
    case 'engine-failure':
    case 'transmission-failure':
      recs.push({ type: 'tow', label: 'Heavy-Duty Tow', note: 'Drivetrain fault — recover to partner shop.' });
      recs.push({ type: 'mobile-repair', label: 'Shop Diagnostics', note: 'Coordinate shop intake on arrival.' });
      break;
    case 'fuel-delivery':
      recs.push({ type: 'fuel', label: 'Emergency Fuel Drop', note: 'Deliver enough fuel to reach nearest station.' });
      break;
    case 'lockout':
      recs.push({ type: 'locksmith', label: 'Commercial Locksmith', note: 'Cab/trailer entry without damage.' });
      break;
    case 'accident':
      recs.push({ type: 'medical', label: 'Emergency Services', note: 'Confirm injuries; dispatch 911 if anyone is hurt.' });
      recs.push({ type: 'heavy-recovery', label: 'Heavy Recovery', note: 'Scene clearance + vehicle recovery.' });
      break;
    case 'cargo-shift':
      recs.push({ type: 'heavy-recovery', label: 'Load Recovery Crew', note: 'Re-secure cargo & verify stability before moving.' });
      break;
    case 'medical':
      recs.push({ type: 'medical', label: 'Emergency Services (911)', note: 'Immediate medical response to your coordinates.' });
      break;
    case 'weather':
      recs.push({ type: 'dispatch', label: 'HQ Corridor Desk', note: 'Shelter routing + corridor hold guidance.' });
      break;
    case 'law-enforcement':
      recs.push({ type: 'dispatch', label: 'HQ Compliance Desk', note: 'Document interaction; provide paperwork support.' });
      break;
    default:
      recs.push({ type: t.vendorType, label: 'HQ Coordination', note: 'HQ will triage and dispatch the right provider.' });
  }
  return recs;
}

function actions(input: IntakeInput): string[] {
  const list: string[] = [];
  if (!input.safe) {
    list.push('Move to a safe location away from traffic if possible.');
    list.push('Activate hazard lights and deploy reflective triangles.');
  }
  switch (input.typeId) {
    case 'tire-blowout':
      list.push('Do not attempt to drive on a shredded tire.', 'Photograph the tire and rim for the vendor.');
      break;
    case 'engine-failure':
    case 'transmission-failure':
    case 'mechanical-failure':
      list.push('Note any warning lights, smells, or sounds.', 'Avoid restarting if you smell fuel or see smoke.');
      break;
    case 'fuel-delivery':
      list.push('Confirm exact fuel type required.', 'Stage in a spot a fuel truck can safely reach.');
      break;
    case 'lockout':
      list.push('Confirm keys are not locked in a running cab.');
      break;
    case 'accident':
      list.push('Check everyone for injuries.', 'Do not admit fault; collect scene photos and other-party info.');
      break;
    case 'cargo-shift':
      list.push('Do not open doors if load may fall.', 'Inspect straps/chains and document shift.');
      break;
    case 'trailer-failure':
      list.push('Inspect coupling, brakes, and lights before moving.');
      break;
    case 'medical':
      list.push('Call 911 immediately if life-threatening.', 'Stay on the line with the HQ coordinator.');
      break;
    case 'weather':
      list.push('Seek the nearest safe haven; avoid overpasses in high wind.');
      break;
    case 'law-enforcement':
      list.push('Stay calm and cooperative.', 'Record badge/unit info and request HQ on the line.');
      break;
    default:
      list.push('Describe the situation so HQ can dispatch the right help.');
  }
  list.push('Stay with the vehicle and the load until help arrives.');
  return list;
}

function escalation(severityScore: number, input: IntakeInput): string {
  if (input.typeId === 'medical' || input.typeId === 'accident') {
    return 'Immediate escalation to live HQ agent + emergency services.';
  }
  if (!input.safe || severityScore >= 75) {
    return 'Escalate to live HQ agent now — high-severity, unsafe staging.';
  }
  if (severityScore >= 45) {
    return 'Assign HQ coordinator; escalate to live agent if vendor ETA slips.';
  }
  return 'Standard AI coordination — HQ monitors until resolved.';
}

/** Build the full AI incident package from auto-gathered context + intent. */
export function buildEmergencyIntelligence(input: IntakeInput): EmergencyIntelligence {
  const t = getEmergencyType(input.typeId);
  const severityScore = computeSeverityScore(input);
  const riskScore = computeRiskScore(input);
  const where = input.gps
    ? `near ${input.gps.lat.toFixed(3)}, ${input.gps.lng.toFixed(3)}`
    : 'at an unconfirmed location';
  const route = input.originLabel && input.destinationLabel
    ? `${input.originLabel} → ${input.destinationLabel}`
    : null;
  const load = input.loaded ? 'loaded' : 'unloaded';
  const safety = input.safe ? 'reports they are safe' : 'reports an UNSAFE situation';

  const title = `${t.label}${input.severity === 'critical' ? ' (Critical)' : ''} • ${input.driverName ?? 'Driver'}`;

  const descParts: string[] = [];
  descParts.push(`${input.driverName ?? 'Driver'} activated SOS for a ${t.label.toLowerCase()} while ${load}, ${where}, and ${safety}.`);
  if (route) descParts.push(`Route ${route}${input.remainingMiles != null ? ` • ${Math.round(input.remainingMiles)} mi remaining` : ''}${input.etaMinutes != null ? ` • ETA ${input.etaMinutes} min` : ''}.`);
  if (input.truck || input.trailer) descParts.push(`Equipment ${[input.truck, input.trailer].filter(Boolean).join(' / ')}.`);
  if (input.weather || input.riskLevel) descParts.push(`Corridor ${input.riskLevel ?? 'Low'} risk${input.weather ? ` • ${input.weather}` : ''}.`);
  if (input.notes) descParts.push(`Driver note: "${input.notes}".`);

  return {
    title,
    description: descParts.join(' '),
    severityScore,
    riskScore,
    driverStatus: input.safe ? 'Safe — awaiting assistance' : 'UNSAFE — priority response',
    shipmentStatus: input.shipmentId ? `${input.shipmentId} • ${input.shipmentStatus ?? 'active'}` : 'No active shipment linked',
    recommendedActions: actions(input),
    vendorRecommendations: vendorRecs(input),
    escalationRecommendation: escalation(severityScore, input),
  };
}

/** Map fine severity intent to the legacy 3-bucket SOS severity. */
export function toSosSeverity(sev: EmergencySeverity): 'low' | 'high' | 'critical' {
  return sev;
}

/**
 * Derive HQ triage priority from intake answers + emergency type.
 *  - critical: injury reported, or driver not in a safe location
 *  - high: no injury but the vehicle cannot move safely
 *  - medium: fuel / lockout / weather when otherwise safe
 *  - high: default for everything else
 */
export function computeEmergencyPriority(intake: IntakeAnswers, typeId: EmergencyTypeId): EmergencyPriority {
  if (intake.injured === 'yes' || intake.safeLocation === 'no') return 'critical';
  if (intake.injured === 'no' && intake.canMove === 'no') return 'high';
  if (typeId === 'fuel-delivery' || typeId === 'lockout' || typeId === 'weather') return 'medium';
  return 'high';
}

/** Map triage priority to the 3-bucket SOS severity the ecosystem expects. */
export function priorityToSeverity(priority: EmergencyPriority): EmergencySeverity {
  if (priority === 'critical') return 'critical';
  if (priority === 'high') return 'high';
  return 'low';
}

/**
 * Format a human-friendly emergency number (VL-EC-000001). Without a central
 * counter we derive a stable 6-digit suffix from the incident id / timestamp so
 * each case shows a consistent, professional reference.
 */
export function formatEmergencyNumber(seed: string | number): string {
  const raw = typeof seed === 'number' ? seed : Array.from(String(seed)).reduce((a, c) => a + c.charCodeAt(0), 0) + Number(String(seed).replace(/\D/g, '').slice(-6) || 0);
  const six = Math.abs(Math.floor(raw)) % 1_000_000;
  return `VL-EC-${String(six).padStart(6, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Nearby support POIs                                                  */
/* ------------------------------------------------------------------ */

export type NearbyKind = 'safe-haven' | 'fuel' | 'hotel' | 'hospital' | 'vendor';

export type NearbyPlace = {
  id: string;
  kind: NearbyKind;
  name: string;
  distanceMiles: number;
  etaMinutes: number;
};

const SAFE_HAVENS = ['Pilot Travel Center', 'Loves Travel Stop', 'TA Travel Center', 'Rest Area Mile 142', 'Weigh Station Lot'];
const FUEL_STOPS = ['Pilot #441', 'Flying J #228', 'Loves #517', 'Speedway Truck Lane', 'Sapp Bros Fuel'];
const HOTELS = ['Comfort Inn', 'La Quinta Inn', 'Motel 6', 'Holiday Inn Express', 'Super 8'];
const HOSPITALS = ['Regional Medical Center', 'St. Mary Hospital', 'County General', 'Mercy Urgent Care', 'Memorial Hospital'];
const VENDORS = ['TruckPro Mobile Repair', 'FleetNet Tire Service', 'Rapid Tow & Recovery', 'Interstate Diesel', 'RoadOne Heavy Recovery'];

/** Deterministic pseudo-random from a numeric seed (no external deps). */
function seeded(seed: number, i: number): number {
  const x = Math.sin(seed * 999 + i * 37.7) * 10000;
  return x - Math.floor(x);
}

/**
 * Derive plausible nearby support POIs around the driver's GPS. Deterministic
 * so the same incident always shows the same options. When GPS is missing we
 * return distance-agnostic placeholders so HQ still has candidate vendors.
 */
export function deriveNearbyPlaces(gps?: { lat: number; lng: number } | null): NearbyPlace[] {
  const seed = gps ? Math.abs(gps.lat * 1000 + gps.lng * 1000) : 1234;
  const pick = (arr: string[], kind: NearbyKind, i: number): NearbyPlace => {
    const r = seeded(seed, i);
    const name = arr[Math.floor(r * arr.length) % arr.length];
    const distanceMiles = Math.round((1.5 + seeded(seed, i + 50) * 28) * 10) / 10;
    const etaMinutes = Math.max(4, Math.round((distanceMiles / 42) * 60) + Math.round(seeded(seed, i + 90) * 8));
    return { id: `${kind}-${i}`, kind, name, distanceMiles, etaMinutes };
  };
  const out: NearbyPlace[] = [
    pick(SAFE_HAVENS, 'safe-haven', 1),
    pick(FUEL_STOPS, 'fuel', 2),
    pick(HOTELS, 'hotel', 3),
    pick(HOSPITALS, 'hospital', 4),
    pick(VENDORS, 'vendor', 5),
    pick(VENDORS, 'vendor', 6),
  ];
  return out.sort((a, b) => a.distanceMiles - b.distanceMiles);
}

export const NEARBY_LABEL: Record<NearbyKind, string> = {
  'safe-haven': 'Safe Haven',
  fuel: 'Fuel Stop',
  hotel: 'Hotel',
  hospital: 'Hospital',
  vendor: 'Vendor',
};

/* ------------------------------------------------------------------ */
/* Billing preparation (states only — no processing)                   */
/* ------------------------------------------------------------------ */

export type EmergencyBilling = {
  currency: 'USD';
  activationFeeUsd: number;
  activationState: 'pending' | 'authorized' | 'captured' | 'waived';
  vendorPaymentState: 'not-required' | 'pending' | 'authorized' | 'settled';
  estimatedVendorUsd: number | null;
};

/** Prepare the billing state machine for an incident. No charge is made. */
export function prepareBilling(typeId: EmergencyTypeId): EmergencyBilling {
  const estimates: Partial<Record<EmergencyTypeId, number>> = {
    'tire-blowout': 320,
    'mechanical-failure': 450,
    'engine-failure': 900,
    'transmission-failure': 950,
    'fuel-delivery': 180,
    lockout: 140,
    accident: 1500,
    'cargo-shift': 600,
    'trailer-failure': 420,
  };
  return {
    currency: 'USD',
    activationFeeUsd: 100,
    activationState: 'pending',
    vendorPaymentState: typeId === 'medical' || typeId === 'law-enforcement' || typeId === 'weather' ? 'not-required' : 'pending',
    estimatedVendorUsd: estimates[typeId] ?? null,
  };
}
