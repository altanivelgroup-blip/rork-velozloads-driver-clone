import { useAppearance } from '@/providers/appearance';
import React, { useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { ActionButton, Card, SectionTitle, getUiStyles } from '@/components/ui';
import { LocalizedText as Text } from '@/components/LocalizedText';

import { useLanguage } from '@/providers/language';
import { documentOnboardingWindow, documentChecklistProgress, documentReminder, documentOnboardingStatus } from '@/utils/documentOnboarding';
import type { DriverApprovalController } from '@/components/DriverApprovalCard';
import { getProfileLayout } from '@/utils/profileLayout';

export function useDocumentOnboarding(startedAt: unknown, approval: DriverApprovalController) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);
  const window = documentOnboardingWindow(startedAt, now);
  const status = documentOnboardingStatus({
    hydrated: approval.hydrated, running: approval.running, error: !!approval.error,
    isApproved: approval.snapshot?.isApproved === true, status: approval.snapshot?.status, window,
  });
  return { window, status };
}

export function DocumentOnboardingCard({ onboarding, approval, onOpenDocuments }: {
  onboarding: ReturnType<typeof useDocumentOnboarding>; approval: DriverApprovalController; onOpenDocuments: () => void;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const { t } = useLanguage();
  const { width, fontScale } = useWindowDimensions();
  const wide = getProfileLayout(width, fontScale) === 'wide';
  if (approval.snapshot?.isApproved && !approval.error) return null;
  const { window } = onboarding;
  // A checklist is an estimate of document completeness, not operational authorization.
  const progress = approval.error ? null : documentChecklistProgress(approval.snapshot?.checklist);
  return (
    <>
      <SectionTitle title={t('Document onboarding')} />
      <Card>
        {window.kind === 'active' ? (
          <Text style={{ fontSize: 26, fontWeight: '900', color: palette.cyan }}>
            {t(window.daysRemaining === 1 ? '{count} day remaining' : '{count} days remaining', { count: window.daysRemaining })}
          </Text>
        ) : window.kind === 'ended' ? (
          <Text style={{ fontSize: 20, fontWeight: '900', color: palette.yellow }}>{t('Completion period ended')}</Text>
        ) : null}
        <Text style={[styles.muted, { marginTop: 4 }]}>{t(documentReminder(window))}</Text>
        {progress ? (
          <View style={{ marginTop: 14, gap: 6 }}>
            <View style={{ flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'flex-start', justifyContent: 'space-between', flexWrap: wide ? 'wrap' : 'nowrap', gap: 6 }}>
              <Text style={{ color: palette.chrome, fontWeight: '800', flexShrink: 1 }}>{t('Document categories on file')}</Text>
              <Text style={{ color: palette.chrome, fontWeight: '900', flexShrink: 1 }}>{progress.complete}/{progress.total} ({progress.percent}%)</Text>
            </View>
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: progress.total, now: progress.complete }} style={{ height: 9, borderRadius: 6, backgroundColor: palette.cloud, overflow: 'hidden' }}>
              <View style={{ height: 9, borderRadius: 6, width: `${progress.percent}%` as `${number}%`, backgroundColor: palette.green }} />
            </View>
          </View>
        ) : null}
        <Text style={[styles.muted, { marginTop: 10 }]}>{t('This completion period is a reminder, not an approval or authorization to transport cargo.')}</Text>
        <View style={{ marginTop: 12 }}><ActionButton label={t('Open document wallet')} tone="blue" onPress={onOpenDocuments} /></View>
      </Card>
    </>
  );
}
