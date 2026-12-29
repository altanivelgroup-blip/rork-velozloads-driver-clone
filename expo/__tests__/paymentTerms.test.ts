import { describe, expect, test } from 'bun:test';
import { PAYMENT_TERMS_LABEL, paymentTermsOptionFor, resolvePaymentTermsHours } from '@/utils/paymentTerms';
import { translate } from '@/providers/language';

const { normalizeMarketplaceListing } = await import('@/services/secureMarketplace');
const { mapMarketplaceListingToLoad } = await import('@/providers/driverLoads');

const published = {
  shipmentId: 'VL-20001',
  marketplaceStatus: 'published',
  visible: true,
  isActive: true,
  archived: false,
  updatedAt: { seconds: 100 },
  transportType: 'FREIGHT',
  pickupCity: 'Dallas',
  pickupState: 'TX',
  deliveryCity: 'Denver',
  deliveryState: 'CO',
};

describe('shipper payment terms (checklist 4.4)', () => {
  test('resolves only 48 / 72 hours', () => {
    expect(resolvePaymentTermsHours(48)).toBe(48);
    expect(resolvePaymentTermsHours(72)).toBe(72);
    expect(resolvePaymentTermsHours('72')).toBe(72);
    expect(resolvePaymentTermsHours(24)).toBe(undefined);
    expect(resolvePaymentTermsHours(null)).toBe(undefined);
    expect(resolvePaymentTermsHours(undefined)).toBe(undefined);
    expect(resolvePaymentTermsHours('48h')).toBe(undefined);
  });

  test('falls back to option A/B when hours are missing', () => {
    expect(resolvePaymentTermsHours(undefined, 'A')).toBe(48);
    expect(resolvePaymentTermsHours(null, 'b')).toBe(72);
    expect(resolvePaymentTermsHours(null, 'C')).toBe(undefined);
    expect(paymentTermsOptionFor(48)).toBe('A');
    expect(paymentTermsOptionFor(72)).toBe('B');
    expect(paymentTermsOptionFor(undefined)).toBe(undefined);
  });

  test('listing with 72h terms carries through to the load-board view model', () => {
    const listing = normalizeMarketplaceListing('VL-20001', { ...published, paymentTermsHours: 72, paymentTermsOption: 'B' });
    expect(listing?.paymentTermsHours).toBe(72);
    expect(listing?.paymentTermsOption).toBe('B');
    const load = mapMarketplaceListingToLoad(listing!);
    expect(load.paymentTermsHours).toBe(72);
  });

  test('older listing without terms (null from HQ) shows nothing', () => {
    const listing = normalizeMarketplaceListing('VL-20001', { ...published, paymentTermsHours: null, paymentTermsOption: null });
    expect(listing?.paymentTermsHours).toBe(undefined);
    expect(mapMarketplaceListingToLoad(listing!).paymentTermsHours).toBe(undefined);
  });

  test('label text in English and Spanish', () => {
    expect(translate('en', PAYMENT_TERMS_LABEL, { hours: 48 })).toBe('Shipper pays you within 48 hrs of delivery');
    expect(translate('es', PAYMENT_TERMS_LABEL, { hours: 72 })).toBe('El remitente te paga dentro de 72 horas después de la entrega');
  });
});
