import type { User } from 'firebase/auth';
import { PILOT_IN_APP_ONLY_EMAILS, normalizeEmail } from '@/services/pilotAuth';
import {
  collection,
  limit,
  getDocsFromServer,
  onSnapshot,
  query,
  where,
  type FirestoreError,
  type Unsubscribe,
} from 'firebase/firestore';
import { getFirebaseFirestore } from '@/services/firebase';
import type {
  MarketplaceAcceptanceResult,
  MarketplaceListing,
  MarketplaceSubscriptionState,
} from '@/types/marketplace';
import type { CargoType } from '@/types/domain';
import { paymentTermsOptionFor, resolvePaymentTermsHours } from '@/utils/paymentTerms';

export const ACCEPT_MARKETPLACE_SHIPMENT_URL =
  'https://acceptmarketplaceshipment-diwgc4xtla-uc.a.run.app';

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const parsed = Number(value.replace(/[$,]/g, '').trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function timestampMillis(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  const record = asRecord(value);
  if (!record) return 0;
  const toMillis = record.toMillis;
  if (typeof toMillis === 'function') {
    try {
      const result = (toMillis as () => unknown)();
      return typeof result === 'number' && Number.isFinite(result) ? result : 0;
    } catch {
      return 0;
    }
  }
  const seconds = asNumber(record.seconds);
  return seconds !== undefined ? seconds * 1000 : 0;
}

function endpoint(data: UnknownRecord, kind: 'pickup' | 'delivery'): MarketplaceListing['pickup'] {
  const direct = asRecord(data[kind]);
  const legacy = asRecord(data[kind === 'pickup' ? 'origin' : 'destination']);
  return {
    city: asString(data[`${kind}City`]) ?? asString(direct?.city) ?? asString(legacy?.city) ?? 'Area withheld',
    state: asString(data[`${kind}State`]) ?? asString(direct?.state) ?? asString(legacy?.state) ?? '',
  };
}

function cargoType(data: UnknownRecord): CargoType {
  const explicit = asString(data.cargoType)?.toLowerCase();
  if (explicit === 'auto' || explicit === 'freight' || explicit === 'equipment') return explicit;
  const transport = (asString(data.transportType) ?? asString(data.transportMode))?.toUpperCase();
  if (transport === 'FREIGHT') return 'freight';
  if (transport === 'EQUIPMENT') return 'equipment';
  return 'auto';
}

/** Confirmed test/mock load numbers that must never appear on the load board. */
const BLOCKED_TEST_LOAD_NUMBERS: ReadonlySet<string> = new Set([
  'L-319861',
  '319861',
]);

const BLOCKED_TEST_PATTERNS: ReadonlyArray<string> = ['L-319861', '319861'];

function isBlockedLoadNumber(value: string): boolean {
  if (BLOCKED_TEST_LOAD_NUMBERS.has(value)) return true;
  for (const pattern of BLOCKED_TEST_PATTERNS) {
    if (value.includes(pattern)) return true;
  }
  return false;
}

/** Normalize and whitelist a sanitized listing without carrying private source fields forward. */
export function normalizeMarketplaceListing(documentId: string, data: UnknownRecord): MarketplaceListing | null {
  const shipmentId = asString(data.shipmentId) ?? asString(data.canonicalShipmentId) ?? documentId;
  if (!shipmentId) return null;
  const loadNum = asString(data.loadNumber) ?? '';
  if (loadNum && isBlockedLoadNumber(loadNum)) return null;
  if (isBlockedLoadNumber(shipmentId)) return null;
  if (data.marketplaceStatus !== 'published' || data.visible !== true || data.isActive !== true || data.archived !== false) return null;
  const freight = asRecord(data.freight);
  const commodity = asRecord(data.freightCommodity) ?? asRecord(data.commodity);
  const pricing = asRecord(data.pricing);
  const paymentTermsHours = resolvePaymentTermsHours(data.paymentTermsHours, data.paymentTermsOption);
  const positive = (n: number | undefined) => n !== undefined && n > 0 ? n : undefined;
  const cents = positive(asNumber(data.carrierPay));
  const payout = positive(asNumber(data.payout)) ?? positive(asNumber(pricing?.carrierPay)) ?? (cents !== undefined ? cents / 100 : undefined);
  // An unpriced listing cannot be offered to a driver.
  if (payout === undefined) return null;
  return {
    shipmentId,
    loadNumber: asString(data.loadNumber),
    marketplaceStatus: 'published',
    visible: true,
    isActive: true,
    archived: false,
    // Prefer updatedAt, but HQ/publish listings may only write postedAt / postedAtIso.
    // Missing timestamps must NOT exclude a listing — they sort to the bottom.
    updatedAtMs:
      timestampMillis(data.updatedAt)
      || timestampMillis(data.postedAt)
      || timestampMillis(data.postedAtIso)
      || timestampMillis(data.publishedAt)
      || timestampMillis(data.createdAt),
    cargoType: cargoType(data),
    transportType: asString(data.transportType),
    equipmentType: asString(data.equipmentType) ?? asString(data.trailerType),
    pickup: endpoint(data, 'pickup'),
    delivery: endpoint(data, 'delivery'),
    commodity: asString(data.commodityDescription) ?? asString(freight?.commodityDescription) ?? asString(commodity?.description),
    weightLbs: asNumber(data.weightLbs) ?? asNumber(freight?.weightLbs) ?? asNumber(commodity?.weightLbs),
    pieceCount: asNumber(data.pieceCount) ?? asNumber(freight?.pieceCount) ?? asNumber(commodity?.pieceCount),
    palletCount: asNumber(data.palletCount) ?? asNumber(freight?.palletCount) ?? asNumber(commodity?.palletCount),
    miles: [asNumber(data.distanceMiles), asNumber(data.miles), asNumber(data.distance)].find((n) => n !== undefined && n > 0),
    distanceEstimated: data.distanceEstimated === true,
    deadhead: asNumber(data.deadhead) ?? asNumber(data.deadheadMiles),
    // payout and pricing.carrierPay are USD; sanitized listing carrierPay is cents.
    payout,
    fuelEstimate: asNumber(data.fuelEstimate) ?? asNumber(pricing?.fuelSurcharge),
    tolls: asNumber(data.tolls),
    // New listings carry explicit USD/cents aliases. Keep legacy `rpm`
    // in dollars because existing Driver listings already store USD/mi there.
    rpm: asNumber(data.rpmUsd)
      ?? (asNumber(data.rpmCents) !== undefined ? asNumber(data.rpmCents)! / 100 : undefined)
      ?? asNumber(pricing?.rpm)
      ?? asNumber(data.rpm),
    hotDemand: data.hotDemand === true,
    aiConfidence: asNumber(data.aiConfidence),
    etaIso: asString(data.etaIso),
    paymentTermsHours,
    paymentTermsOption: paymentTermsOptionFor(paymentTermsHours),
  };
}

function subscriptionErrorMessage(error: FirestoreError): string {
  if (error.code === 'permission-denied') return 'Secure marketplace access is not active for this Driver yet.';
  if (error.code === 'failed-precondition') return 'Secure marketplace is waiting for its required database index.';
  return 'Secure marketplace loads are temporarily unavailable.';
}

/** Subscribe to the exact server-constrained secure marketplace query. */
export const MARKETPLACE_WINDOW_STEP = 100;
export const MARKETPLACE_MAX_WINDOW = 1000;

export function subscribeToSecureMarketplace(
  user: User | null,
  onState: (state: MarketplaceSubscriptionState) => void,
  requestedWindow = MARKETPLACE_WINDOW_STEP,
): Unsubscribe {
  if (!user) {
    onState({ listings: [], error: 'Sign in to view secure marketplace loads.' });
    return () => undefined;
  }
  const db = getFirebaseFirestore();
  // Four equality guards only. Server-side sort on updatedAt is omitted because
  // Firestore drops any listing missing that field and needs a composite index.
  // Assigned shipments already use this same pattern. Newest-first is applied
  // client-side below.
  const windowSize = Number.isFinite(requestedWindow) ? Math.max(MARKETPLACE_WINDOW_STEP, Math.min(MARKETPLACE_MAX_WINDOW, Math.trunc(requestedWindow))) : MARKETPLACE_WINDOW_STEP;
  const marketplaceQuery = query(
    collection(db, 'marketplaceListings'),
    where('marketplaceStatus', '==', 'published'),
    where('visible', '==', true),
    where('isActive', '==', true),
    where('archived', '==', false),
    limit(windowSize),
  );
  let stopped = false;
  let unsubscribe: Unsubscribe = () => undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = 5000;
  const connect = () => {
    if (stopped) return;
    unsubscribe = onSnapshot(
      marketplaceQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        // An empty cache is not evidence that the server has no loads.
        if (snapshot.metadata.fromCache && snapshot.empty) {
          onState({ listings: null, error: 'Connecting to the live marketplace. Showing the last available loads.' });
          return;
        }
        retryDelay = 5000;
        const listings = snapshot.docs
          .map((item) => normalizeMarketplaceListing(item.id, item.data() as UnknownRecord))
          .filter((item): item is MarketplaceListing => item !== null)
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        onState({ listings, error: null, windowFull: snapshot.size >= windowSize });
      },
      (error) => {
        if (stopped) return;
        console.log('[secureMarketplace] subscription unavailable', error.code);
        const accessDenied = error.code === 'permission-denied' || error.code === 'unauthenticated';
        // Never retain data after access is revoked. For a temporary failure,
        // retain the last snapshot and explicitly show the connection warning.
        onState({ listings: accessDenied ? [] : null, error: subscriptionErrorMessage(error) });
        if (!accessDenied && error.code !== 'failed-precondition') {
          retryTimer = setTimeout(connect, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 60000);
        }
      },
    );
  };
  connect();
  return () => {
    stopped = true;
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    unsubscribe();
  };
}

export const DRIVER_NOT_ELIGIBLE_MESSAGE =
  'This Driver account is not eligible to accept marketplace loads.';

export const OWNER_LOGIN_CANNOT_ACCEPT_MESSAGE =
  'This owner login can open the driver app, but the marketplace only assigns loads to a Driver account.';

export const OTHER_ROLE_CANNOT_ACCEPT_MESSAGE =
  'This login is not a Driver account, so the marketplace will not assign a load to it.';

export type MarketplaceDriverClaims = {
  email?: string | null;
  role?: string | null;
  status?: string | null;
};

export type MarketplaceDriverPrep =
  | { action: 'ready' }
  | { action: 'provision' }
  | { action: 'blocked'; message: string };

const DRIVER_HARD_STOPS = new Set(['suspended', 'disabled', 'banned', 'rejected', 'blocked']);

/**
 * An open assignment never blocks another accept. Auto haulers carry several
 * cars, so "assigned" or "on a load" is still a driver who may take the next one.
 * Only a hard stop, another role, or the owner login is refused here.
 * The marketplace function remains the only assignment.
 */
export function canAcceptAnotherMarketplaceLoad(openAssignmentCount: number): boolean {
  return Number.isFinite(openAssignmentCount) && openAssignmentCount >= 0;
}

/**
 * The accept function trusts custom claims, not the in-app Pilot identity.
 * Missing claims can be registered the same way signup does. A different role,
 * a suspended driver, or the owner login is never overwritten from here.
 */
export function prepareMarketplaceDriver(input: MarketplaceDriverClaims): MarketplaceDriverPrep {
  const role = (input.role ?? '').trim().toLowerCase();
  const status = (input.status ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const ownerLogin = PILOT_IN_APP_ONLY_EMAILS.has(normalizeEmail(input.email));
  if (role === 'driver' && DRIVER_HARD_STOPS.has(status)) {
    return { action: 'blocked', message: DRIVER_NOT_ELIGIBLE_MESSAGE };
  }
  if (role === 'driver') return { action: 'ready' };
  if (role) return { action: 'blocked', message: OTHER_ROLE_CANNOT_ACCEPT_MESSAGE };
  if (ownerLogin) return { action: 'blocked', message: OWNER_LOGIN_CANNOT_ACCEPT_MESSAGE };
  return { action: 'provision' };
}

export function readAcceptanceErrorCode(body: unknown): string | null {
  const record = asRecord(body);
  const raw = asString(record?.error) ?? asString(record?.code) ?? asString(record?.reason);
  if (!raw || !/^[A-Za-z0-9_.:-]{1,48}$/.test(raw)) return null;
  return raw;
}

export function marketplaceAcceptanceError(status: number, code?: string | null): string {
  const normalized = (code ?? '').toLowerCase().replace(/[._]/g, '-');
  switch (status) {
    case 401:
      return 'Your session expired. Sign in again and retry.';
    case 403:
      if (normalized.includes('app-check') || normalized.includes('appcheck')) {
        return 'Marketplace acceptance could not verify this app session. Retry from the installed driver app.';
      }
      if (normalized.includes('approval') || normalized.includes('document')) {
        return 'This Driver account needs approved documents before it can accept marketplace loads.';
      }
      if (
        normalized.includes('active-load') ||
        normalized.includes('already-assigned') ||
        normalized.includes('current-shipment') ||
        normalized.includes('one-load') ||
        normalized.includes('capacity')
      ) {
        return 'The marketplace server still allows only one open load. This app can hold every car on the trailer, but the server has to assign the next one.';
      }
      return DRIVER_NOT_ELIGIBLE_MESSAGE;
    case 404:
      return 'This load is no longer available.';
    case 409:
      return 'This load is no longer available. Check Trips before retrying in case it was already assigned to you.';
    case 422:
      if (normalized === 'driver-identity-required') return 'Your registered driver name is missing. Complete your driver profile before accepting this load.';
      if (normalized === 'driver-identity-conflict') return 'Your driver profiles do not match. Contact HQ to correct your account before accepting this load.';
      return 'This marketplace request is invalid.';
    case 429:
      return 'Too many attempts. Wait a moment and retry.';
    default:
      return status >= 500
        ? 'Marketplace acceptance is temporarily unavailable.'
        : 'The load could not be accepted.';
  }
}

export class MarketplaceAcceptanceError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(status: number, code: string | null) {
    super(marketplaceAcceptanceError(status, code));
    this.name = 'MarketplaceAcceptanceError';
    this.status = status;
    this.code = code;
  }
}

/** Validate the authoritative response and require the requested shipment ID. */
export function parseMarketplaceAcceptanceResult(
  value: unknown,
  expectedShipmentId: string,
): MarketplaceAcceptanceResult | null {
  const record = asRecord(value);
  const shipmentId = asString(record?.shipmentId);
  if (record?.accepted !== true || !shipmentId || shipmentId !== expectedShipmentId) return null;
  const time = record.performedAt;
  const performedAt = typeof time === 'number' && Number.isFinite(time) && time > 0
    ? time
    : asString(time) ?? null;
  return { shipmentId, accepted: true, loadNumber: asString(record.loadNumber), performedAt };
}

/** Check the signed-in driver's own assignments after an ambiguous response.
 * A request can commit on the server even if the connection drops afterward.
 */
async function confirmAssignedShipment(user: User, shipmentId: string): Promise<MarketplaceAcceptanceResult | null> {
  try {
    const assigned = await getDocsFromServer(query(
      collection(getFirebaseFirestore(), 'shipments'),
      where('driverId', '==', user.uid),
    ));
    const match = assigned.docs.find((item) => item.id === shipmentId && item.data().driverId === user.uid);
    if (!match) return null;
    const data = match.data();
    const closed = new Set(['delivered', 'completed', 'cancelled', 'canceled', 'withdrawn', 'archived']);
    if (data.archived === true || [data.status, data.operationalStatus, data.freightStatus]
      .some((value) => typeof value === 'string' && closed.has(value.trim().toLowerCase()))) return null;
    return {
      shipmentId,
      accepted: true,
      loadNumber: asString(match.data().loadNumber),
      performedAt: null,
    };
  } catch {
    return null;
  }
}

/** Build the minimal authenticated request; profile and tenant fields are never accepted. */
export function createMarketplaceAcceptanceRequest(token: string, shipmentId: string): RequestInit {
  return {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ shipmentId }),
  };
}

/** Accept a marketplace shipment only through the authoritative backend transaction. */
export async function acceptSecureMarketplaceShipment(
  user: User | null,
  shipmentId: string,
): Promise<MarketplaceAcceptanceResult> {
  if (!user) throw new Error('Sign in to accept marketplace loads.');
  const normalizedId = shipmentId.trim();
  if (!normalizedId) throw new Error('This marketplace request is invalid.');
  let response: Response;
  try {
    const token = await user.getIdToken(true);
    response = await fetch(
      ACCEPT_MARKETPLACE_SHIPMENT_URL,
      createMarketplaceAcceptanceRequest(token, normalizedId),
    );
  } catch {
    const confirmed = await confirmAssignedShipment(user, normalizedId);
    if (confirmed) return confirmed;
    throw new Error('Could not confirm acceptance. Check Trips before retrying.');
  }
  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (response.status === 409 || response.status === 404 || response.status >= 500) {
      const confirmed = await confirmAssignedShipment(user, normalizedId);
      if (confirmed) return confirmed;
    }
    const code = readAcceptanceErrorCode(body);
    console.log('[secureMarketplace] accept rejected', response.status, code ?? 'none');
    throw new MarketplaceAcceptanceError(response.status, code);
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // The assignment may already have committed. Verify it below.
  }
  const result = parseMarketplaceAcceptanceResult(payload, normalizedId);
  if (result) return result;
  const confirmed = await confirmAssignedShipment(user, normalizedId);
  if (confirmed) return confirmed;
  throw new Error('Could not confirm acceptance. Check Trips before retrying.');
}
