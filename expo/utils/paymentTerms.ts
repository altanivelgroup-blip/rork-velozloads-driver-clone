/**
 * Shipper payment terms shown to drivers BEFORE accepting a load (checklist 4.4).
 *
 * The HQ publish function copies `paymentTermsHours` (48 | 72) and
 * `paymentTermsOption` ('A' | 'B') from the shipment onto the marketplace
 * listing. Older loads have no terms; for those we show nothing.
 */
export type PaymentTermsHours = 48 | 72;
export type PaymentTermsOption = 'A' | 'B';

const HOURS_BY_OPTION: Record<PaymentTermsOption, PaymentTermsHours> = { A: 48, B: 72 };

/** Returns 48 or 72 when the listing carries valid terms, otherwise undefined. */
export function resolvePaymentTermsHours(rawHours: unknown, rawOption?: unknown): PaymentTermsHours | undefined {
  const numeric =
    typeof rawHours === 'number'
      ? rawHours
      : typeof rawHours === 'string' && rawHours.trim() !== ''
        ? Number(rawHours.trim())
        : NaN;
  if (numeric === 48 || numeric === 72) return numeric;
  if (typeof rawOption === 'string') {
    const o = rawOption.trim().toUpperCase();
    if (o === 'A' || o === 'B') return HOURS_BY_OPTION[o];
  }
  return undefined;
}

export function paymentTermsOptionFor(hours: PaymentTermsHours | undefined): PaymentTermsOption | undefined {
  return hours === 48 ? 'A' : hours === 72 ? 'B' : undefined;
}

/** English source string (translated via the app language provider). */
export const PAYMENT_TERMS_LABEL = 'Shipper pays you within {hours} hrs of delivery';
