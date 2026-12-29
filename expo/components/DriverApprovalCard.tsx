import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants } from '@/constants/appearance';
import { useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BadgeCheck, ShieldAlert } from 'lucide-react-native';
import { ActionButton, Card, LiveDot, Pill, ScanSweep, SectionTitle } from '@/components/ui';
import { LocalizedText as Text } from '@/components/LocalizedText';

import { useLanguage } from '@/providers/language';
import {
  loadDriverWallet,
  loadStoredApproval,
  reconcileDriverApproval,
  runDriverApproval,
} from '@/services/driverApprovalAgent';
import {
  composeSnapshot,
  modelLabel,
  reviewDriverDocuments,
  type ChecklistState,
  type DriverApprovalSnapshot,
} from '@/services/driverApproval';

export type DriverApprovalController = {
  snapshot: DriverApprovalSnapshot | null;
  hydrated: boolean;
  running: boolean;
  error: string | null;
  run: () => Promise<void>;
};

const STATE_COLORVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  pass: palette.green,
  photo: palette.yellow,
  expired: palette.red,
  review: palette.amber,
  missing: palette.red,
}; });

/** Only tell the driver to sign in when they are actually signed out. */
function walletErrorMessage(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message = error instanceof Error ? error.message : '';
  if (message === 'unauthenticated' || code === 'unauthenticated') {
    return 'Could not read the document wallet. Sign in and try again.';
  }
  if (code === 'permission-denied') {
    return 'Your document wallet is not reachable right now. This is on our side, not yours. Please try again later.';
  }
  return 'The approval check could not finish. Please try again in a moment.';
}

export function useDriverApproval(uid: string | undefined, displayName?: string): DriverApprovalController {
  const { language } = useLanguage();
  const [snapshot, setSnapshot] = useState<DriverApprovalSnapshot | null>(null);
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!uid) {
      setSnapshot(null);
      setHydrated(true);
      return;
    }
    try {
      const documents = await loadDriverWallet(uid);
      const local = reviewDriverDocuments({ displayName, documents });
      const stored = await loadStoredApproval(uid);
      const next = composeSnapshot(local, stored);
      setSnapshot(next);
      setError(null);
      if (stored?.status === 'approved' && !next.isApproved) {
        void reconcileDriverApproval(uid);
      }
    } catch (loadError) {
      console.log('[approval-agent] wallet load failed', loadError instanceof Error ? loadError.name : 'read-failed');
      setError(walletErrorMessage(loadError));
    } finally {
      setHydrated(true);
    }
  }, [displayName, uid]);

  useFocusEffect(useCallback(() => {
    void refresh();
  }, [refresh]));

  const run = useCallback(async () => {
    if (!uid || running) return;
    setRunning(true);
    setError(null);
    try {
      const next = await runDriverApproval({
        uid,
        displayName,
        language: language === 'es' ? 'es' : 'en',
      });
      setSnapshot(next);
      void Haptics.notificationAsync(
        next.isApproved ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
      );
    } catch (runError) {
      console.log('[approval-agent] run failed', runError instanceof Error ? runError.name : 'run-failed');
      setError(walletErrorMessage(runError));
    } finally {
      setRunning(false);
    }
  }, [displayName, language, running, uid]);

  return { snapshot, hydrated, running, error, run };
}

export function DriverApprovalCard({
  approval,
  onOpenDocuments,
  statusLabel: onboardingStatusLabel,
}: {
  approval: DriverApprovalController;
  onOpenDocuments: () => void;
  statusLabel?: string;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const STATE_COLOR = STATE_COLORVariants[appearanceMode];
  const styles = stylesVariants[appearanceMode];
  const { t } = useLanguage();
  const snapshot = approval.snapshot;
  const approved = snapshot?.isApproved === true;
  const rejected = snapshot?.status === 'rejected';
  const statusLabel = onboardingStatusLabel ?? (!approval.hydrated
    ? 'Review'
    : approved
      ? 'Approved'
      : rejected
        ? 'Blocked'
        : snapshot?.status === 'needs_review'
          ? 'Needs review'
          : 'Not approved');
  const tone = statusLabel === 'Approved' ? palette.green : statusLabel === 'Restricted' || statusLabel === 'Blocked' ? palette.red : palette.yellow;

  return (
    <View>
      <SectionTitle title={t('Approval Agent')} action={t(statusLabel)} />
      <Card style={{ borderColor: `${tone}99`, borderWidth: 1.4 }}>
        <ScanSweep tone={statusLabel === 'Approved' ? 'cyan' : 'blue'} />
        <View style={styles.heading}>
          {statusLabel === 'Approved' ? <BadgeCheck color={tone} size={16} /> : <ShieldAlert color={tone} size={16} />}
          <Text style={[styles.kicker, { color: tone }]}>{t('DOCUMENT SCREENING')}</Text>
          {approval.running ? <LiveDot tone="cyan" size={6} /> : null}
        </View>
        <Text style={styles.summary}>
          {approval.error ?? snapshot?.summary ?? 'A driver is not approved until this agent clears every required document.'}
        </Text>
        {snapshot?.stale ? (
          <Text style={styles.stale}>Documents changed since the last check. Approval is paused until you run it again.</Text>
        ) : null}
        <View style={styles.list}>
          {(snapshot?.checklist ?? []).map((item) => (
            <View key={item.id} style={styles.row}>
              <View style={[styles.dot, { backgroundColor: STATE_COLOR[item.state] }]} />
              <Text style={styles.rowLabel}>{item.label}</Text>
              <Text style={[styles.rowDetail, { color: STATE_COLOR[item.state] }]}>{item.detail}</Text>
            </View>
          ))}
        </View>
        {snapshot && snapshot.findings.length > 0 ? (
          <View style={styles.findings}>
            <Text style={styles.findingsTitle}>Findings</Text>
            {snapshot.findings.map((finding, index) => (
              <Text key={`${finding.code}-${index}`} style={styles.finding}>
                {finding.message}
              </Text>
            ))}
          </View>
        ) : null}
        {snapshot?.reviewedAt && !snapshot.stale ? (
          <Text style={styles.model}>{t('Screened by')} {modelLabel(snapshot.model)}</Text>
        ) : null}
        <Text style={styles.disclaimer}>
          This is a document screening check. It is not a government identity verification.
        </Text>
        <ActionButton
          label={approval.running ? t('Checking documents…') : approved ? t('Run approval check again') : t('Run approval check')}
          tone={approved ? 'blue' : 'yellow'}
          disabled={approval.running || !approval.hydrated}
          onPress={() => { void approval.run(); }}
        />
        <Pressable onPress={onOpenDocuments} style={styles.link} hitSlop={8}>
          <Text style={styles.linkText}>Open document wallet</Text>
        </Pressable>
        {snapshot ? (
          <View style={styles.pills}>
            <Pill label={t(statusLabel)} color={tone} />
          </View>
        ) : null}
      </Card>
    </View>
  );
}

const stylesVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kicker: { flex: 1, fontSize: 11, fontWeight: '900', letterSpacing: 1.1 },
  summary: { color: palette.chrome, fontSize: 14, fontWeight: '700', lineHeight: 20, marginTop: 10 },
  stale: { color: palette.yellow, fontSize: 12, fontWeight: '800', marginTop: 8 },
  list: { marginTop: 14, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  rowLabel: { flex: 1, color: palette.ink, fontSize: 13, fontWeight: '800' },
  rowDetail: { fontSize: 11, fontWeight: '900', letterSpacing: 0.4 },
  findings: { marginTop: 14, gap: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: palette.line },
  findingsTitle: { color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  finding: { color: palette.chrome, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  model: { color: palette.cyan, fontSize: 11, fontWeight: '800', marginTop: 12 },
  disclaimer: { color: palette.muted, fontSize: 11, fontWeight: '700', lineHeight: 16, marginTop: 8, marginBottom: 12 },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: palette.cyan, fontSize: 13, fontWeight: '900' },
  pills: { flexDirection: 'row', marginTop: 4 },
}); });
