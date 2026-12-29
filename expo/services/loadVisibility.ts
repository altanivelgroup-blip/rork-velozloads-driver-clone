/**
 * Pure load-visibility rules for the Driver app.
 *
 * Public marketplace discovery reads the canonical `marketplaceListings`
 * collection (the sanitized backend projection) via the exact server-constrained
 * query in `services/secureMarketplace.ts`. Assigned loads read `shipments`
 * through a UID-filtered query. This module holds the defensive client-side
 * mirrors of those contracts plus the shared test-load blocklist.
 *
 * Security note: these are CLIENT-SIDE checks only. They shape what the app
 * renders; Firestore security rules remain the database-level enforcement of
 * tenant isolation and access control.
 */

export type LoadDocument = Record<string, unknown>;

function asStr(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

/**
 * Confirmed test / mock load numbers that must never appear on the load board.
 * Mirrors the ecosystem blocklist so stale test docs without explicit flags
 * are still excluded from the marketplace and available-load queries.
 */
export const BLOCKED_TEST_LOAD_NUMBERS: ReadonlySet<string> = new Set([
  'L-319861',
  '319861',
]);

const BLOCKED_TEST_PATTERNS: ReadonlyArray<string> = ['L-319861', '319861'];

export function isProductionFlagged(data: LoadDocument): boolean {
  const flags = [data.isDemo, data.demo, data.isTest, data.test, data.seed, data.isSeed, data.mock, data.isMock, data.sample, data.isSample, data.nonProduction, data.isNonProduction, data.environment, data.env]
    .filter((v) => v !== undefined && v !== null)
    .map((v) => String(v).toLowerCase());
  if (flags.some((v) => ['demo', 'test', 'seed', 'mock', 'sample', 'fake', 'dev'].includes(v))) return true;
  const candidateKeys = ['loadNumber', 'loadId', 'id', 'shipmentId', 'canonicalShipmentId', 'reference', 'referenceNumber', 'orderNumber', 'dispatchNumber', 'load', 'number', 'name'];
  const candidates = candidateKeys
    .map((k) => data[k])
    .filter((v) => v !== undefined && v !== null)
    .map((v) => String(v).trim());
  const nested = [data.details, data.load, data.meta, data.info, data.shipment]
    .filter((v): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v))
    .flatMap((obj) => candidateKeys.map((k) => obj[k]).filter((v) => v !== undefined && v !== null).map((v) => String(v).trim()));
  for (const val of [...candidates, ...nested]) {
    if (BLOCKED_TEST_LOAD_NUMBERS.has(val)) return true;
    for (const pattern of BLOCKED_TEST_PATTERNS) {
      if (val.includes(pattern)) return true;
    }
  }
  return false;
}

/**
 * True only when the shipment document is assigned directly to the given
 * driver uid. Assigned loads use a `where('driverId', '==', uid)` shipments
 * query; this is the defensive client-side mirror of that contract. Private
 * shipments without the driver's own uid are never treated as assigned loads.
 */
export function isAssignedShipment(data: LoadDocument, driverUid: string): boolean {
  const docDriverId = asStr(data.driverId);
  return docDriverId !== undefined && docDriverId === driverUid;
}
