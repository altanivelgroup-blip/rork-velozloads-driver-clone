import type { Shipment } from '@/providers/ecosystem';
import { compositeScore, deriveRisk, scoreToSeverity, type Severity } from '@/utils/corridorRisk';
import { estimateRouteMiles } from '@/utils/routeDistance';

/**
 * Earnings & ROI — operational profitability intelligence for owner-operators.
 *
 * Pulls payout / fuel / miles / deadhead / risk off the active shipment, then
 * derives:
 *   - net profit (payout − fuel − tolls − deadhead fuel)
 *   - RPM (loaded + all-in)
 *   - risk-adjusted delay cost (weather + traffic exposure × $/hr)
 *   - efficiency score 0–100 weighting RPM, deadhead ratio, and risk
 *
 * Centralized here so the cockpit, wallet, and load details all read from a
 * single tactical source of truth.
 */

export type TripEarnings = {
  payout: number;
  fuel: number;
  tolls: number;
  deadheadFuel: number;
  net: number;
  loadedMiles: number;
  deadheadMiles: number;
  totalMiles: number;
  rpm: number;          // loaded $/mi
  allInRpm: number;     // payout / (loaded + deadhead)
  weeklyEstimate: number;
  hasShipment: boolean;
};

export type RiskImpact = {
  delayMinutes: number;
  delayCost: number;
  rpmPenalty: number;    // est $/mi efficiency erosion
  severity: Severity;
  score: number;         // composite 0–100
  notes: string[];
};

export type EfficiencyBreakdown = {
  score: number;          // 0–100
  tier: 'Elite' | 'Strong' | 'Steady' | 'Watch';
  rpmComponent: number;
  deadheadComponent: number;
  riskComponent: number;
  hint: string;
};

const DIESEL_PER_GALLON = 3.95;
const TARGET_MPG = 8.2; // fallback when the driver has no saved truck profile MPG
const OPERATING_COST_PER_HOUR = 78; // truck + driver opportunity cost

/** Saved truck analytics profile fields used for fuel-cost ROI. */
export type DriverTruckMpg = {
  mpgLoaded?: unknown;
  mpgTowing?: unknown;
  mpgEmpty?: unknown;
  fuelType?: unknown;
} | null | undefined;

/**
 * Resolve the effective MPG for fuel-cost math from the logged-in driver's
 * saved `drivers/{uid}.truckProfile`. Prefers loaded/towing economy, then
 * empty, then the legacy 8.2 fallback.
 */
function resolveTruckMpg(profile: DriverTruckMpg): number {
  const mpg = firstPositiveNumber(
    asNumber(profile?.mpgLoaded),
    asNumber(profile?.mpgTowing),
    asNumber(profile?.mpgEmpty),
  );
  return mpg ?? TARGET_MPG;
}

type FreightPricing = {
  carrierPay?: unknown;
  fuelSurcharge?: unknown;
  accessorialBudget?: unknown;
  detentionRate?: unknown;
  layoverRate?: unknown;
  distanceMiles?: unknown;
};

type PricedShipment = Shipment & {
  payout?: unknown;
  rate?: unknown;
  rpm?: unknown;
  miles?: unknown;
  distanceMiles?: unknown;
  deadhead?: unknown;
  tolls?: unknown;
  fuelEstimate?: unknown;
  fuelSurcharge?: unknown;
  accessorialBudget?: unknown;
  carrierPay?: unknown;
  transportMode?: unknown;
  shipmentType?: unknown;
  pricing?: FreightPricing | null;
};

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[$,]/g, '').trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function isFreightShipment(s?: PricedShipment | null): boolean {
  const mode = typeof s?.transportMode === 'string' ? s.transportMode.toUpperCase() : undefined;
  return s?.cargoType === 'freight' || mode === 'FREIGHT' || !!s?.pricing;
}

function firstPositiveNumber(...values: (number | undefined)[]): number | undefined {
  return values.find((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0);
}

/** Pull profitability numbers off the active shipment with safe defaults. */
export function getStoredLoadMiles(shipment?: {
  miles?: unknown;
  distanceMiles?: unknown;
  pricing?: unknown;
} | null): number | undefined {
  const pricing = shipment?.pricing as { distanceMiles?: unknown } | null | undefined;
  return firstPositiveNumber(asNumber(shipment?.miles), asNumber(shipment?.distanceMiles), asNumber(pricing?.distanceMiles));
}

export function computeEarnings(shipment?: Shipment | null, truckProfile?: DriverTruckMpg): TripEarnings {
  const s = shipment as PricedShipment | null | undefined;
  const mpg = resolveTruckMpg(truckProfile);
  const pricing = s?.pricing ?? undefined;
  const hasShipment = !!s;
  const isFreight = isFreightShipment(s);
  const storedLoadedMiles = getStoredLoadMiles(s);
  const estimatedLoadedMiles = isFreight
    ? estimateRouteMiles(
        {
          city: s?.pickup?.city ?? s?.origin?.city,
          state: s?.pickup?.state ?? s?.origin?.state,
          lat: s?.pickupGeo?.lat,
          lng: s?.pickupGeo?.lng,
        },
        {
          city: s?.delivery?.city ?? s?.destination?.city,
          state: s?.delivery?.state ?? s?.destination?.state,
          lat: s?.deliveryGeo?.lat,
          lng: s?.deliveryGeo?.lng,
        },
      )
    : undefined;
  const loadedMiles = Math.max(0, Math.round(storedLoadedMiles ?? estimatedLoadedMiles ?? 0));
  const deadheadMiles = Math.max(0, Math.round(asNumber(s?.deadhead) ?? 0));

  const carrierPay = asNumber(pricing?.carrierPay) ?? asNumber(s?.carrierPay);
  const fuelSurcharge = asNumber(pricing?.fuelSurcharge) ?? asNumber(s?.fuelSurcharge);
  const accessorialBudget = asNumber(pricing?.accessorialBudget) ?? asNumber(s?.accessorialBudget);
  const hasFreightPricing = isFreightShipment(s) && (carrierPay !== undefined || fuelSurcharge !== undefined || accessorialBudget !== undefined);
  const freightPayout = Math.round((carrierPay ?? 0) + (fuelSurcharge ?? 0) + (accessorialBudget ?? 0));

  const payout = Math.max(
    0,
    Math.round(
      hasFreightPricing
        ? freightPayout
        : asNumber(s?.payout) ?? asNumber(s?.rate) ?? (loadedMiles ? loadedMiles * 2.74 : 0),
    ),
  );
  const fuel = Math.max(
    0,
    Math.round(fuelSurcharge ?? asNumber(s?.fuelEstimate) ?? (loadedMiles ? (loadedMiles / mpg) * DIESEL_PER_GALLON : 0)),
  );
  const tolls = Math.max(0, Math.round(asNumber(s?.tolls) ?? 0));
  const deadheadFuel = Math.round((deadheadMiles / mpg) * DIESEL_PER_GALLON);
  const net = payout - fuel - tolls - deadheadFuel;
  const totalMiles = Math.max(1, loadedMiles + deadheadMiles);
  const rpm = loadedMiles > 0 ? payout / loadedMiles : 0;
  const allInRpm = payout / totalMiles;
  return {
    payout,
    fuel,
    tolls,
    deadheadFuel,
    net,
    loadedMiles: hasShipment ? loadedMiles : 0,
    deadheadMiles: hasShipment ? deadheadMiles : 0,
    totalMiles,
    rpm: Math.round(rpm * 100) / 100,
    allInRpm: Math.round(allInRpm * 100) / 100,
    weeklyEstimate: Math.round(net * 3.2),
    hasShipment,
  };
}

/** Translate corridor risk into a dollarized exposure for ROI awareness. */
export function computeRiskImpact(shipment?: Shipment | null): RiskImpact {
  const corridor = shipment?.origin && shipment?.destination
    ? `${shipment.origin.city} ${shipment.destination.city}`
    : '';
  const baseRisk = (shipment?.weatherRisk ?? 'Low') as 'Low' | 'Medium' | 'High';
  const modules = deriveRisk(corridor, baseRisk);
  const score = compositeScore(modules);
  const severity = scoreToSeverity(score);

  // Heuristic mapping: composite score → delay minutes, capped.
  const delayMinutes = severity === 'critical' ? 95
    : severity === 'elevated' ? 55
    : severity === 'moderate' ? 22
    : 6;
  const delayCost = Math.round((delayMinutes / 60) * OPERATING_COST_PER_HOUR);
  const rpmPenalty = severity === 'critical' ? 0.34
    : severity === 'elevated' ? 0.19
    : severity === 'moderate' ? 0.08
    : 0.02;

  // Surface top 2 contributing modules.
  const notes = [...modules]
    .sort((a, b) => (b.severity === a.severity ? 0 : b.severity === 'critical' ? 1 : a.severity === 'critical' ? -1 : b.severity === 'elevated' ? 1 : -1))
    .filter((m) => m.severity !== 'low')
    .slice(0, 2)
    .map((m) => `${m.title}: ${m.summary}`);

  return {
    delayMinutes,
    delayCost,
    rpmPenalty: Math.round(rpmPenalty * 100) / 100,
    severity,
    score,
    notes: notes.length ? notes : ['Corridor stable — no significant ROI exposure.'],
  };
}

/** Composite efficiency score weighting RPM, deadhead ratio, and risk. */
export function computeEfficiency(earnings: TripEarnings, risk: RiskImpact): EfficiencyBreakdown {
  // RPM component: $2.00 = 40pts, $3.50 = 95pts.
  const rpmComponent = Math.max(0, Math.min(100, Math.round(((earnings.rpm - 1.5) / 2.5) * 100)));
  // Deadhead component: 0% = 100, 25%+ = 30.
  const dhRatio = earnings.deadheadMiles / Math.max(1, earnings.loadedMiles);
  const deadheadComponent = Math.max(20, Math.min(100, Math.round(100 - dhRatio * 280)));
  // Risk component: invert composite score.
  const riskComponent = Math.max(0, Math.min(100, 100 - risk.score));

  const score = Math.round(rpmComponent * 0.5 + deadheadComponent * 0.3 + riskComponent * 0.2);
  const tier: EfficiencyBreakdown['tier'] = score >= 88 ? 'Elite' : score >= 72 ? 'Strong' : score >= 55 ? 'Steady' : 'Watch';
  const hint = tier === 'Elite'
    ? 'Premium corridor performance — protect this margin.'
    : tier === 'Strong'
    ? 'Solid trip. Trim deadhead or risk exposure to push elite.'
    : tier === 'Steady'
    ? 'Acceptable margins. Watch corridor risk + reload positioning.'
    : 'Profitability under pressure — verify reload before commit.';
  return { score, tier, rpmComponent, deadheadComponent, riskComponent, hint };
}
