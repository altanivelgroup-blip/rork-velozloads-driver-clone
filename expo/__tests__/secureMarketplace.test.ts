import { describe, expect, test } from 'bun:test';

const {
  createMarketplaceAcceptanceRequest,
  marketplaceAcceptanceError,
  normalizeMarketplaceListing,
  canAcceptAnotherMarketplaceLoad,
  prepareMarketplaceDriver,
  readAcceptanceErrorCode,
  parseMarketplaceAcceptanceResult,
} = await import('@/services/secureMarketplace');

describe('secure marketplace', () => {
  test('normalizes FREIGHT listings and excludes private fields', () => {
    const listing = normalizeMarketplaceListing('VL-10901', {
      shipmentId: 'VL-10901',
      marketplaceStatus: 'published',
      visible: true,
      isActive: true,
      archived: false,
      carrierPay: 185000,
      updatedAt: { seconds: 100 },
      transportType: 'FREIGHT',
      equipmentType: 'hotshot_gooseneck',
      pickupCity: 'Albuquerque',
      pickupState: 'NM',
      deliveryCity: 'Salt Lake City',
      deliveryState: 'UT',
      commodityDescription: 'Palletized freight',
      weightLbs: 12000,
      customerName: 'Private Customer',
      pickupContact: 'Private Contact',
    });

    expect(listing?.cargoType).toBe('freight');
    expect(listing?.equipmentType).toBe('hotshot_gooseneck');
    expect(listing?.commodity).toBe('Palletized freight');
    expect(listing?.weightLbs).toBe(12000);
    expect(listing?.updatedAtMs).toBe(100000);
    expect(listing).not.toHaveProperty('customerName');
    expect(listing).not.toHaveProperty('pickupContact');
  });

  test('rejects records that fail any marketplace security condition', () => {
    expect(normalizeMarketplaceListing('VL-1', {
      marketplaceStatus: 'published',
      visible: true,
      isActive: true,
      archived: true,
    })).toBeNull();
  });

  test('keeps a published listing even when updatedAt is missing', () => {
    const listing = normalizeMarketplaceListing('VL-10902', {
      shipmentId: 'VL-10902',
      marketplaceStatus: 'published',
      visible: true,
      isActive: true,
      archived: false,
      carrierPay: 185000,
      postedAtIso: '2026-09-16T21:00:00.000Z',
    });
    expect(listing).not.toBeNull();
    expect(listing?.shipmentId).toBe('VL-10902');
    expect(listing?.updatedAtMs).toBe(Date.parse('2026-09-16T21:00:00.000Z'));
  });

  test('accepts the server timestamp format and verifies the requested shipment', () => {
    expect(parseMarketplaceAcceptanceResult({
      accepted: true, shipmentId: 'VL-10901', loadNumber: 'VL-10901', performedAt: 1797350000000,
    }, 'VL-10901')).toEqual({
      accepted: true, shipmentId: 'VL-10901', loadNumber: 'VL-10901', performedAt: 1797350000000,
    });
    expect(parseMarketplaceAcceptanceResult({
      accepted: true, shipmentId: 'VL-10902', performedAt: '2026-12-15T00:00:00Z',
    }, 'VL-10901')).toBeNull();
    expect(parseMarketplaceAcceptanceResult({ accepted: false, shipmentId: 'VL-10901' }, 'VL-10901')).toBeNull();
    expect(parseMarketplaceAcceptanceResult({
      accepted: true, shipmentId: 'VL-10901', performedAt: '2026-12-15T00:00:00Z',
    }, 'VL-10901')?.performedAt).toBe('2026-12-15T00:00:00Z');
  });

  test('acceptance request sends only shipmentId in its body', () => {
    const request = createMarketplaceAcceptanceRequest('token-value', 'VL-10901');
    expect(request.method).toBe('POST');
    expect(JSON.parse(String(request.body))).toEqual({ shipmentId: 'VL-10901' });
    expect(JSON.parse(String(request.body))).not.toHaveProperty('driverId');
  });

  test('maps backend conflict and authorization errors safely', () => {
    expect(marketplaceAcceptanceError(422, 'driver_identity_required')).toContain('registered driver name');
    expect(marketplaceAcceptanceError(422, 'driver_identity_conflict')).toContain('profiles do not match');
    expect(marketplaceAcceptanceError(403)).toContain('not eligible');
    expect(marketplaceAcceptanceError(403, 'active-load')).toContain('every car on the trailer');
    expect(marketplaceAcceptanceError(403, 'document-approval')).toContain('approved documents');
    expect(marketplaceAcceptanceError(409)).toContain('already accepted');
    expect(marketplaceAcceptanceError(500)).toContain('temporarily unavailable');
    expect(readAcceptanceErrorCode({ error: 'permission-denied' })).toBe('permission-denied');
    expect(readAcceptanceErrorCode({ error: 'not a safe code!!!' })).toBeNull();
  });

  test('registers a claim-less driver and never overwrites another role', () => {
    expect(prepareMarketplaceDriver({ email: 'driver@example.com', role: null, status: null }).action).toBe('provision');
    expect(prepareMarketplaceDriver({ email: 'driver@example.com', role: 'DRIVER', status: 'active' }).action).toBe('ready');
    expect(prepareMarketplaceDriver({ email: 'driver@example.com', role: 'DRIVER', status: 'assigned' }).action).toBe('ready');
    expect(prepareMarketplaceDriver({ email: 'driver@example.com', role: 'DRIVER', status: 'on_trip' }).action).toBe('ready');
    expect(prepareMarketplaceDriver({ email: 'driver@example.com', role: 'DRIVER', status: 'suspended' }).action).toBe('blocked');
    expect([0, 1, 7, 9].every((count) => canAcceptAnotherMarketplaceLoad(count))).toBe(true);
    expect(prepareMarketplaceDriver({ email: 'driver@example.com', role: 'SHIPPER', status: 'active' }).action).toBe('blocked');
    expect(prepareMarketplaceDriver({ email: 'altanivelgroup@gmail.com', role: null, status: null }).action).toBe('blocked');
    expect(prepareMarketplaceDriver({ email: 'altanivelgroup@gmail.com', role: 'SUPER_ADMIN', status: 'active' }).action).toBe('blocked');
  });
});
