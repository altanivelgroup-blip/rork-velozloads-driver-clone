import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants } from '@/constants/appearance';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Clock } from 'lucide-react-native';

import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';
import { PAYMENT_TERMS_LABEL, resolvePaymentTermsHours } from '@/utils/paymentTerms';

/**
 * "Shipper pays you within 48 hrs of delivery" label shown on every
 * pre-accept load view. Renders nothing for older loads without terms.
 */
export function PaymentTermsBadge({ hours, compact = false }: { hours: unknown; compact?: boolean }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const s = sVariants[appearanceMode];
  const { t } = useLanguage();
  const valid = resolvePaymentTermsHours(hours);
  if (!valid) return null;
  return (
    <View testID="payment-terms-badge" style={[s.wrap, compact && s.compact]}>
      <Clock color={palette.green} size={compact ? 12 : 14} />
      <Text style={[s.text, compact && s.textCompact]}>{t(PAYMENT_TERMS_LABEL, { hours: valid })}</Text>
    </View>
  );
}

const sVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: `${palette.green}55`,
    backgroundColor: `${palette.green}1A`,
  },
  compact: { marginTop: 10, paddingHorizontal: 10, paddingVertical: 6, gap: 6 },
  text: { color: palette.green, fontWeight: '900', fontSize: 13, letterSpacing: 0.2 },
  textCompact: { fontSize: 11 },
}); });
