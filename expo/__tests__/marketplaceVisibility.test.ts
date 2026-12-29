import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalizeMarketplaceListing } from '@/services/secureMarketplace';
import { BLOCKED_TEST_LOAD_NUMBERS, isAssignedShipment, isProductionFlagged } from '@/services/loadVisibility';

/**
 * Available Loads contract: public offers come ONLY from the canonical
 * `marketplaceListings` collection (sanitized backend projection) through the
 * exact server-constrained query; assigned loads come from a separate
 * UID-filtered `shipments` query. These tests prove the eligibility rules,
 * tenant behavior, blocklist, and that no direct driver self-assignment exists.
 */

const DRIVER_UID = 'driver-uid-1';

const publishedListing = {
  marketplaceStatus: 'published',
  visible: true,
  isActive: true,
  archived: false,
  shipmentId: 'VL-10901',
  loadNumber: 'VL-10901',
  companyId: 'tenant-alpha', // public marketplace offer — tenant fields are informational only
  updatedAt: { seconds: 1758000000, nanoseconds: 0 },
};

function driverLoadsSource(): string {
  return readFileSync(fileURLToPath(new URL('../providers/driverLoads.tsx', import.meta.url).href), 'utf8');
}

function secureMarketplaceSource(): string {
  return readFileSync(fileURLToPath(new URL('../services/secureMarketplace.ts', import.meta.url).href), 'utf8');
}

describe('marketplaceListings: public offer eligibility', () => {
  test('a published, visible, active, unarchived listing is shown', () => {
    const listing = normalizeMarketplaceListing('doc-1', publishedListing);
    expect(listing).not.toBeNull();
    expect(listing?.shipmentId).toBe('VL-10901');
    expect(listing?.marketplaceStatus).toBe('published');
  });

  test('a published listing missing updatedAt is still shown (sorts by postedAt fallback)', () => {
    const { updatedAt: _omit, ...withoutUpdatedAt } = publishedListing;
    void _omit;
    const listing = normalizeMarketplaceListing('doc-1b', {
      ...withoutUpdatedAt,
      postedAtIso: '2026-09-16T22:00:00.000Z',
    });
    expect(listing).not.toBeNull();
    expect(listing?.shipmentId).toBe('VL-10901');
    expect(listing?.updatedAtMs).toBeGreaterThan(0);
  });

  test('an accepted listing is hidden', () => {
    expect(normalizeMarketplaceListing('doc-2', { ...publishedListing, marketplaceStatus: 'accepted' })).toBeNull();
  });

  test('a withdrawn listing is hidden', () => {
    expect(normalizeMarketplaceListing('doc-3', { ...publishedListing, marketplaceStatus: 'withdrawn' })).toBeNull();
  });

  test('an invisible listing is hidden', () => {
    expect(normalizeMarketplaceListing('doc-4', { ...publishedListing, visible: false })).toBeNull();
    expect(normalizeMarketplaceListing('doc-4b', { ...publishedListing, visible: 'true' })).toBeNull();
  });

  test('an inactive listing is hidden', () => {
    expect(normalizeMarketplaceListing('doc-5', { ...publishedListing, isActive: false })).toBeNull();
  });

  test('an archived listing is hidden', () => {
    expect(normalizeMarketplaceListing('doc-6', { ...publishedListing, archived: true })).toBeNull();
  });

  test('a listing from another tenant is visible because it is a public marketplace offer', () => {
    const listing = normalizeMarketplaceListing('doc-7', { ...publishedListing, shipmentId: 'VL-777', companyId: 'tenant-beta', tenantId: 'tenant-beta', organizationId: 'tenant-beta' });
    expect(listing).not.toBeNull();
    expect(listing?.shipmentId).toBe('VL-777');
  });
});

describe('marketplaceListings: L-319861 blocklist stays active', () => {
  test('a blocked listing never normalizes to a shown load', () => {
    expect(normalizeMarketplaceListing('doc-8', { ...publishedListing, shipmentId: 'L-319861', loadNumber: 'L-319861' })).toBeNull();
    expect(normalizeMarketplaceListing('doc-9', { ...publishedListing, shipmentId: 'VL-OTHER', loadNumber: 'REF-319861-B' })).toBeNull();
    expect(normalizeMarketplaceListing('doc-10', { ...publishedListing, shipmentId: '319861' })).toBeNull();
  });

  test('BLOCKED_TEST_LOAD_NUMBERS still contains the blocked test load numbers', () => {
    expect(BLOCKED_TEST_LOAD_NUMBERS.has('L-319861')).toBe(true);
    expect(BLOCKED_TEST_LOAD_NUMBERS.has('319861')).toBe(true);
    expect(BLOCKED_TEST_LOAD_NUMBERS.has('VL-10901')).toBe(false);
  });

  test('isProductionFlagged still blocks the test load on any fallback surface', () => {
    expect(isProductionFlagged({ id: 'VL-OTHER-1', loadNumber: 'L-319861' })).toBe(true);
    expect(isProductionFlagged({ id: 'VL-10901', loadNumber: 'VL-10901' })).toBe(false);
  });
});

describe('assigned loads: separate UID-filtered shipments contract', () => {
  test('a shipment assigned to the signed-in driver is visible in assigned loads', () => {
    expect(isAssignedShipment({ driverId: DRIVER_UID, companyId: 'tenant-alpha', status: 'Assigned' }, DRIVER_UID)).toBe(true);
  });

  test('a shipment assigned to another driver is hidden', () => {
    expect(isAssignedShipment({ driverId: 'other-driver', companyId: 'tenant-alpha' }, DRIVER_UID)).toBe(false);
  });

  test('a private unrelated shipment remains hidden from assigned loads', () => {
    expect(isAssignedShipment({ companyId: 'tenant-alpha', status: 'open' }, DRIVER_UID)).toBe(false);
    expect(isAssignedShipment({ driverId: '', companyId: 'tenant-alpha' }, DRIVER_UID)).toBe(false);
    expect(isAssignedShipment({ driverId: null }, DRIVER_UID)).toBe(false);
  });
});

describe('query contract: marketplaceListings is the only discovery source', () => {
  const driverSource = driverLoadsSource();
  const secureSource = secureMarketplaceSource();

  test('the exact four marketplace filters and limit are applied without orderBy', () => {
    expect(secureSource).toContain("collection(db, 'marketplaceListings')");
    expect(secureSource).toContain("where('marketplaceStatus', '==', 'published')");
    expect(secureSource).toContain("where('visible', '==', true)");
    expect(secureSource).toContain("where('isActive', '==', true)");
    expect(secureSource).toContain("where('archived', '==', false)");
    expect(secureSource).toContain('limit(100)');
    expect(secureSource).not.toContain('orderBy(');
  });

  test('assigned loads use a separate UID-filtered shipments query', () => {
    expect(driverSource).toContain("query(collection(db, 'shipments'), where('driverId', '==', user.uid))");
  });

  test('no unrestricted shipments listener remains for marketplace discovery', () => {
    expect(driverSource).not.toContain("orderBy('updatedAt'");
    expect(driverSource).not.toContain('limit(400)');
    expect(driverSource).not.toContain("collection(db, 'loads')");
  });

  test('acceptance goes through the secure backend endpoint only', () => {
    expect(driverSource).toContain('acceptSecureMarketplaceShipment(user, load.id)');
  });

  test('direct driver self-assignment is not introduced', () => {
    expect(driverSource).not.toContain('setDoc(');
    expect(driverSource).not.toContain('updateDoc(');
    expect(driverSource).not.toContain('addDoc(');
    expect(driverSource).not.toContain("doc(db, 'shipments'");
    expect(driverSource).not.toContain("doc(db, 'loads'");
  });

  test('temporary schema diagnostics are removed', () => {
    expect(driverSource).not.toContain('driverLoads diagnostic');
    expect(driverSource).not.toContain('rejectedScopeFieldSamplesLogged');
  });
});
