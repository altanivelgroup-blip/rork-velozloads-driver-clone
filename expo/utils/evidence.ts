import {
  AlertOctagon,
  Camera,
  CircleGauge,
  Component as ComponentIcon,
  DoorOpen,
  Fingerprint,
  Sofa,
  type LucideIcon,
} from 'lucide-react-native';

/**
 * VelozLoads Driver — Vehicle Evidence & Chain-of-Custody domain.
 *
 * Pure, dependency-free logic that defines the required evidence matrix and
 * computes pickup / delivery readiness. The workflow screen and the
 * useShipmentEvidence hook both read from this single source of truth so the
 * gating rules can never drift between the UI and the persistence layer.
 */

export type EvidencePhase = 'pickup' | 'transit' | 'delivery';

export type EvidenceSlotKey =
  | 'front'
  | 'rear'
  | 'driverSide'
  | 'passengerSide'
  | 'interior'
  | 'vinPlate'
  | 'odometer'
  | 'cargo'
  | 'cargoDetail';

export type EvidenceSlot = { key: EvidenceSlotKey; label: string; icon: LucideIcon };

/** Required condition photos before a vehicle can be marked PICKED UP. */
export const PICKUP_SLOTS: EvidenceSlot[] = [
  { key: 'front', label: 'Front', icon: Camera },
  { key: 'rear', label: 'Rear', icon: Camera },
  { key: 'driverSide', label: 'Driver Side', icon: DoorOpen },
  { key: 'passengerSide', label: 'Passenger Side', icon: DoorOpen },
  { key: 'interior', label: 'Interior', icon: Sofa },
  { key: 'vinPlate', label: 'VIN Plate', icon: Fingerprint },
  { key: 'odometer', label: 'Odometer', icon: CircleGauge },
];

/** Freight uses one required cargo photo and an optional detail photo per stop. */
export const FREIGHT_SLOTS: EvidenceSlot[] = [
  { key: 'cargo', label: 'Cargo', icon: Camera },
  { key: 'cargoDetail', label: 'Cargo detail (optional)', icon: Camera },
];

/** Resolve the explicit transport mode on legacy and current shipment documents. */
export function isFreightShipment(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  for (const field of ['transportMode', 'transportType', 'cargoType']) {
    const kind = typeof data[field] === 'string' ? (data[field] as string).trim().toLowerCase() : '';
    if (kind === 'freight') return true;
    if (kind === 'auto' || kind === 'equipment') return false;
  }
  return false;
}

/** Required condition photos before a vehicle can be marked DELIVERED. */
export const DELIVERY_SLOTS: EvidenceSlot[] = [
  { key: 'front', label: 'Front', icon: Camera },
  { key: 'rear', label: 'Rear', icon: Camera },
  { key: 'driverSide', label: 'Driver Side', icon: DoorOpen },
  { key: 'passengerSide', label: 'Passenger Side', icon: DoorOpen },
  { key: 'interior', label: 'Interior', icon: Sofa },
  { key: 'odometer', label: 'Odometer', icon: CircleGauge },
];

export function slotsForPhase(phase: EvidencePhase, freight = false): EvidenceSlot[] {
  if (freight) return FREIGHT_SLOTS;
  return phase === 'delivery' ? DELIVERY_SLOTS : PICKUP_SLOTS;
}

export function slotLabel(key: string): string {
  return (
    [...PICKUP_SLOTS, ...DELIVERY_SLOTS, ...FREIGHT_SLOTS].find((s) => s.key === key)?.label ?? key
  );
}

/* ---------- Damage taxonomy ---------- */

export type DamageCategory =
  | 'scratch'
  | 'dent'
  | 'broken-glass'
  | 'paint'
  | 'wheel'
  | 'tire'
  | 'missing'
  | 'other';

export type DamageSeverity = 'minor' | 'moderate' | 'severe';

export const DAMAGE_CATEGORIES: { key: DamageCategory; label: string; icon: LucideIcon }[] = [
  { key: 'scratch', label: 'Scratch', icon: AlertOctagon },
  { key: 'dent', label: 'Dent', icon: AlertOctagon },
  { key: 'broken-glass', label: 'Broken Glass', icon: AlertOctagon },
  { key: 'paint', label: 'Paint Damage', icon: AlertOctagon },
  { key: 'wheel', label: 'Wheel Damage', icon: ComponentIcon },
  { key: 'tire', label: 'Tire Damage', icon: ComponentIcon },
  { key: 'missing', label: 'Missing Component', icon: AlertOctagon },
  { key: 'other', label: 'Other', icon: AlertOctagon },
];

export const DAMAGE_SEVERITIES: { key: DamageSeverity; label: string; tone: 'green' | 'yellow' | 'red' }[] = [
  { key: 'minor', label: 'Minor', tone: 'green' },
  { key: 'moderate', label: 'Moderate', tone: 'yellow' },
  { key: 'severe', label: 'Severe', tone: 'red' },
];

export function damageCategoryLabel(key: string): string {
  return DAMAGE_CATEGORIES.find((c) => c.key === key)?.label ?? key;
}

/* ---------- Gating ---------- */

export type ReadinessInput = {
  capturedSlots: Set<string>;
  odometerEntered: boolean;
  signatureCaptured: boolean;
  signerNamed: boolean;
  /** Pickup only — VIN must be verified (and never blocked). */
  vinVerified?: boolean;
  vinBlocked?: boolean;
  /** Delivery only — POD confirmation toggle. */
  podConfirmed?: boolean;
  hasVehicles: boolean;
};

export type Readiness = {
  complete: boolean;
  progress: number;
  missing: string[];
  /** Total required gates vs satisfied gates, for the progress ring. */
  satisfied: number;
  total: number;
};

/**
 * Map live evidence records + signature + odometer + VIN posture into the
 * ReadinessInput shape. Both the evidence workflow screen and the trip status
 * gate call this so the rules can never drift between UI and enforcement.
 */
export function buildReadinessInput(
  phase: 'pickup' | 'delivery',
  records: { phase: string; slot: string }[],
  signature: { paths?: string[]; signerName?: string } | undefined,
  opts: {
    odometerValue?: number | null;
    hasVehicles: boolean;
    vinVerified?: boolean;
    vinBlocked?: boolean;
    podConfirmed?: boolean;
  },
): ReadinessInput {
  const capturedSlots = new Set(records.filter((r) => r.phase === phase).map((r) => r.slot));
  return {
    capturedSlots,
    odometerEntered: opts.odometerValue != null && opts.odometerValue > 0,
    signatureCaptured: !!signature?.paths && signature.paths.length > 0,
    signerNamed: !!signature?.signerName && signature.signerName.trim().length > 1,
    vinVerified: opts.vinVerified,
    vinBlocked: opts.vinBlocked,
    podConfirmed: opts.podConfirmed,
    hasVehicles: opts.hasVehicles,
  };
}

/** Compute pickup/delivery readiness against the required evidence matrix. */
export function computeReadiness(phase: EvidencePhase, input: ReadinessInput, freight = false): Readiness {
  if (freight) {
    const complete = input.capturedSlots.has('cargo');
    return { complete, progress: complete ? 1 : 0, missing: complete ? [] : ['Cargo photo'],
      satisfied: complete ? 1 : 0, total: 1 };
  }
  const slots = slotsForPhase(phase);
  const missing: string[] = [];

  const photoGates = slots.map((s) => ({
    label: `${s.label} photo`,
    ok: input.capturedSlots.has(s.key),
  }));

  const gates: { label: string; ok: boolean }[] = [...photoGates];

  gates.push({ label: 'Odometer reading', ok: input.odometerEntered });

  if (phase === 'pickup') {
    if (input.hasVehicles) {
      gates.push({ label: 'VIN verification', ok: !!input.vinVerified && !input.vinBlocked });
    }
    gates.push({ label: 'Dealer signature', ok: input.signatureCaptured && input.signerNamed });
  } else {
    gates.push({ label: 'Customer signature', ok: input.signatureCaptured && input.signerNamed });
    gates.push({ label: 'POD confirmation', ok: !!input.podConfirmed });
  }

  for (const g of gates) if (!g.ok) missing.push(g.label);
  const satisfied = gates.filter((g) => g.ok).length;
  const total = gates.length;

  return {
    complete: missing.length === 0 && total > 0,
    progress: total === 0 ? 0 : satisfied / total,
    missing,
    satisfied,
    total,
  };
}
