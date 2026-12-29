import { CarrierInvitationCard } from '@/components/CarrierInvitationCard';
import { AppearanceSelector } from '@/components/AppearanceSelector';
import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants } from '@/constants/appearance';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Activity, BadgeCheck, Bed, CheckCircle2, Coffee, Fingerprint, OctagonAlert, ShieldAlert, ShieldCheck, Truck, Wrench, Zap, type LucideIcon } from 'lucide-react-native';
import { DriverApprovalCard, useDriverApproval } from '@/components/DriverApprovalCard';
import { ActionButton, Card, LiveDot, Pill, ScanSweep, Screen, SectionTitle, Stat, StatusBadge, TrustRing, getUiStyles } from '@/components/ui';

import { useAuth } from '@/providers/auth';
import { useEcosystem } from '@/providers/ecosystem';
import { useEquipmentInventory } from '@/providers/equipmentInventory';
import { useVinSecurity } from '@/providers/vinSecurity';
import { DUTY_LABEL, DUTY_TONE, useDriverStatus, type DutyMode } from '@/providers/driverStatus';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';
import { LanguageSelector } from '@/components/LanguageSelector';
import { DriverProfileAvatar } from '@/components/DriverProfileAvatar';
import { DriverClassificationEditor } from '@/components/DriverClassificationFields';
import { DocumentOnboardingCard, useDocumentOnboarding } from '@/components/DocumentOnboardingCard';
import { getProfileLayout, type ProfileLayout } from '@/utils/profileLayout';

const DUTY_ICONS: Record<DutyMode, LucideIcon> = {
  available: Activity,
  'en-route': Truck,
  loading: Wrench,
  'in-transit': Zap,
  delivered: CheckCircle2,
  resting: Coffee,
  emergency: OctagonAlert,
  'off-duty': Bed,
};
const DUTY_ORDER: DutyMode[] = ['available', 'en-route', 'loading', 'in-transit', 'delivered', 'resting', 'off-duty', 'emergency'];

function checklistValue(detail: string | undefined): string {
  return detail ?? 'Missing';
}

function hasSavedValue(...values: unknown[]): boolean {
  return values.some(value => typeof value === 'string' && value.trim().length > 0);
}

function chipTone(detail: string | undefined): 'green' | 'yellow' | 'red' | 'blue' {
  if (detail === 'On file') return 'green';
  if (detail === 'Review' || detail === 'Photo required') return 'yellow';
  return 'red';
}

export default function ProfileScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const profileStyles = profileStylesVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const layout = getProfileLayout(width, fontScale);
  const compact = layout !== 'wide';
  const stacked = layout === 'stacked';
  const { profile, user, logout, saveDriverClassification } = useAuth();
  const { equipmentTruckProfile, equipmentTrailerProfile, driverDocuments } = useEcosystem();
  const { inventory, hasInventory } = useEquipmentInventory();
  const approval = useDriverApproval(user?.uid, profile?.displayName);
  const onboarding = useDocumentOnboarding(profile?.documentOnboardingStartedAt, approval);
  const { trust, securityEvents } = useVinSecurity();
  const recentSecurity = securityEvents.slice(0, 3);
  const { mode, setMode } = useDriverStatus();
  const { t } = useLanguage();
  const elite = trust.verificationScore >= 92;
  const tier = trust.verificationScore >= 92 ? 'ELITE' : trust.verificationScore >= 80 ? 'PROFESSIONAL' : trust.verificationScore >= 65 ? 'VERIFIED' : 'PROVISIONAL';
  const tierColor = elite ? palette.cyan : trust.verificationScore >= 80 ? palette.green : trust.verificationScore >= 65 ? palette.yellow : palette.red;

  const displayName = profile?.displayName ?? user?.email ?? 'Driver';
  const approved = approval.snapshot?.isApproved === true;
  const approvalLabel = onboarding.status;
  const approvalColor = approvalLabel === 'Approved' ? palette.green : approvalLabel === 'Restricted' ? palette.red : approvalLabel === 'Onboarding' ? palette.cyan : palette.yellow;
  const cdlItem = approval.snapshot?.checklist.find((item) => item.id === 'cdl');
  const authorityItem = approval.snapshot?.checklist.find((item) => item.id === 'authority');
  const dotLabel = approval.snapshot?.dotNumber ? `DOT ${approval.snapshot.dotNumber}` : t('DOT not on file');
  const mcLabel = approval.snapshot?.mcNumber ? `MC ${approval.snapshot.mcNumber}` : t('MC not on file');
  const truckDetails = (equipmentTruckProfile ?? {}) as unknown as Record<string, unknown>;
  const trailerDetails = (equipmentTrailerProfile ?? {}) as unknown as Record<string, unknown>;
  const truckDocument = driverDocuments.find(document => document.slug === 'truck-profile-mpg');
  const trailerDocument = driverDocuments.find(document => document.slug === 'trailer-documents');
  const truckOnFile = hasSavedValue(truckDetails.truckMake, truckDetails.truckModel, truckDetails.make, truckDetails.model, truckDocument?.truckMake, truckDocument?.truckModel);
  const trailerOnFile = hasSavedValue(trailerDetails.make, trailerDetails.model, trailerDocument?.trailerVin, trailerDocument?.trailerPlate);
  const initials = (displayName ?? 'VL')
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <LanguageSelector />
        <AppearanceSelector />
        <Card>
          <View style={{ flexDirection: stacked ? 'column' : 'row', gap: 14, alignItems: compact ? 'flex-start' : 'center' }}>
            <View style={{ flexShrink: 0 }}>
              <DriverProfileAvatar key={user?.uid ?? 'guest'} uid={user && profile?.uid === user.uid && !profile.isPilotIdentity ? user.uid : undefined} initials={initials} approved={approvalLabel === 'Approved'} approvalColor={approvalColor} />
            </View>
            <View style={stacked ? profileStyles.stackedIdentity : profileStyles.identity}>
              <Text style={{ fontSize: 22, fontWeight: '900', color: palette.ink, letterSpacing: -0.3 }}>{displayName}</Text>
              <Text style={styles.muted}>
                {t(profile?.carrierType ?? 'Owner Operator')} • {t(profile?.cdlStatus ?? 'Non-CDL')} • {t(profile?.transportType ?? 'Open')} {t('Transport')}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                <LiveDot tone={approvalLabel === 'Approved' ? 'green' : approvalLabel === 'Restricted' ? 'red' : 'yellow'} size={6} />
                <Text style={{ color: approvalColor, fontWeight: '900', fontSize: 11, letterSpacing: 0.8, flexShrink: 1 }}>{t(approvalLabel)}</Text>
              </View>
            </View>
            {!compact ? <Pill label={t(approvalLabel)} color={approvalColor} /> : null}
          </View>
          {/* Compliance row */}
          <View style={[profileStyles.compliance, layout === 'compact' && profileStyles.complianceWrap, stacked && profileStyles.complianceStack]}>
            <ComplianceChip layout={layout} icon={ShieldCheck} label="DOT" value={t(checklistValue(authorityItem?.detail))} tone={chipTone(authorityItem?.detail)} />
            <ComplianceChip layout={layout} icon={BadgeCheck} label="CDL" value={t(checklistValue(cdlItem?.detail))} tone={chipTone(cdlItem?.detail)} />
            <ComplianceChip layout={layout} icon={ShieldCheck} label={t('Agent')} value={approval.snapshot?.reviewedAt && !approval.snapshot.stale ? String(approval.snapshot.score) : t('Unreviewed')} tone={approved ? 'green' : 'yellow'} />
          </View>
        </Card>

        {user && profile && !profile.isPilotIdentity ? <DocumentOnboardingCard onboarding={onboarding} approval={approval} onOpenDocuments={() => router.push('/documents')} /> : null}

        {user && profile && !profile.isPilotIdentity ? (
          <>
            <SectionTitle title={t('Driver classification')} />
            <Card><DriverClassificationEditor key={user.uid} current={profile.driverClassification} onSave={saveDriverClassification} /></Card>
          </>
        ) : null}

        <DriverApprovalCard approval={approval} statusLabel={onboarding.status === 'Onboarding' ? 'Documents needed' : onboarding.status} onOpenDocuments={() => router.push('/documents')} />

        <SectionTitle title={t('Operational Status')} action={mode === 'emergency' ? t('CRITICAL') : t('LIVE')} />
        <Card>
          <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '900', letterSpacing: 1.2 }}>{t('DUTY MODE')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {DUTY_ORDER.map((m) => {
              const Icon = DUTY_ICONS[m];
              return (
                <StatusBadge
                  key={m}
                  label={t(DUTY_LABEL[m])}
                  tone={DUTY_TONE[m]}
                  icon={Icon}
                  active={mode === m}
                  onPress={() => setMode(m)}
                  compact
                />
              );
            })}
          </View>
        </Card>

        <SectionTitle title={t('Driver Trust Center')} action={t(tier)} />
        <Card style={{ borderColor: `${tierColor}99`, borderWidth: 1.4 }}>
          <ScanSweep tone={elite ? 'cyan' : 'blue'} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Fingerprint color={tierColor} size={16} />
            <Text style={{ color: tierColor, fontWeight: '900', fontSize: 11, letterSpacing: 1.2 }}>{t('OPERATIONAL REPUTATION')} • {t(tier)} {t('TIER')}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 14 }}>
            <TrustRing score={trust.verificationScore} label={t('Verified')} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 13 }}>{trust.vinSuccessCount} {t('verified pickups')}</Text>
              <Text style={styles.muted}>{trust.vinMismatchCount} {t('flagged')} • {trust.complianceRating} {t('compliance')}</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                <Pill label={`${trust.totalVerifications} ${t('Total')}`} color={palette.cyan} />
                {trust.vinMismatchCount === 0 ? <Pill label={t('Zero Incidents')} color={palette.green} /> : null}
                {elite ? <Pill label={t('Elite Operator')} color={palette.cyan} /> : null}
              </View>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <Stat label={t('VIN Score')} value={`${trust.verificationScore}%`} tone={trust.verificationScore >= 90 ? 'green' : trust.verificationScore >= 75 ? 'yellow' : 'red'} />
            <Stat label={t('Delivery')} value={`${trust.deliveryScore}`} tone="cyan" />
            <Stat label={t('Dealer')} value={t(trust.dealerTrust)} tone="purple" />
          </View>
        </Card>

        {recentSecurity.length > 0 ? (
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ShieldAlert color={palette.yellow} size={14} />
              <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 11, letterSpacing: 1 }}>{t('RECENT SECURITY EVENTS')}</Text>
            </View>
            {recentSecurity.map((e) => {
              const tone = e.severity === 'critical' ? palette.red : e.severity === 'attention' ? palette.yellow : palette.green;
              return (
                <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: palette.line }}>
                  <LiveDot tone={e.severity === 'critical' ? 'red' : e.severity === 'attention' ? 'yellow' : 'green'} size={6} />
                  <Text style={{ flex: 1, color: palette.ink, fontWeight: '800', fontSize: 12 }} numberOfLines={2}>{e.summary}</Text>
                  <Text style={{ color: tone, fontWeight: '900', fontSize: 9, letterSpacing: 0.8 }}>{e.kind.toUpperCase()}</Text>
                </View>
              );
            })}
          </Card>
        ) : null}

        <SectionTitle title={t('VelozOS Identity')} />
        <Card>
          <Text style={{ fontWeight: '900', color: palette.chrome }}>{t('Role:')} {t(profile?.role ?? '—')}</Text>
          <Text style={styles.muted}>{t('Company:')} {profile?.companyName ?? profile?.companyId ?? t('unassigned')}</Text>
          <Text style={styles.muted}>UID: {user?.uid ?? '—'}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <Pill label={`${t('Trucks on file:')} ${hasInventory ? inventory?.trucks.length ?? 0 : truckOnFile ? 1 : 0}`} color={palette.blue} />
            <Pill label={`${t('Trailers on file:')} ${hasInventory ? inventory?.trailers.length ?? 0 : trailerOnFile ? 1 : 0}`} color={palette.cyan} />
          </View>
          <Text style={[styles.muted, { marginTop: 8 }]}>{t('Counts reflect saved equipment details; document approval is shown separately.')}</Text>
          <View style={{ marginTop: 10 }}><ActionButton label={t('Equipment inventory')} tone="blue" onPress={() => router.push('/equipment' as never)} /></View>
        </Card>

        {user && profile?.uid === user.uid && !profile.isPilotIdentity && <CarrierInvitationCard key={user.uid} />}
        <SectionTitle title={t('Driver Profile')} />
        <Card>
          <Text style={{ fontWeight: '900', color: palette.chrome }}>{dotLabel} • {mcLabel}</Text>
          <Text style={styles.muted}>{t('Approval comes from the document agent, not from a typed status.')}</Text>
        </Card>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <ActionButton label={t('Documents')} tone="black" onPress={() => router.push('/documents')} />
          </View>
          <View style={{ flex: 1 }}>
            <ActionButton label={t('Maintenance')} tone="blue" onPress={() => router.push('/maintenance')} />
          </View>
        </View>

        <ActionButton label={t('Sign Out')} tone="red" onPress={logout} />
      </ScrollView>
    </Screen>
  );
}

function ComplianceChip({ icon: Icon, label, value, tone, layout }: { icon: React.ComponentType<{ color: string; size: number }>; label: string; value: string; tone: 'statusBlue' | 'statusCyan' | 'green' | 'blue' | 'cyan' | 'yellow' | 'red'; layout: ProfileLayout }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const profileStyles = profileStylesVariants[appearanceMode];
  const color = tone === 'green' ? palette.green : tone === 'cyan' ? palette.cyan : tone === 'yellow' ? palette.yellow : tone === 'red' ? palette.red : palette.blue;
  return (
    <View style={[profileStyles.compChip, layout === 'compact' && profileStyles.compChipWrap, layout === 'stacked' && profileStyles.compChipStack, { borderColor: `${color}44` }]}>
      <LinearGradient colors={[`${color}1F`, 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <Icon color={color} size={14} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: palette.muted, fontSize: 10, fontWeight: '900', letterSpacing: 0.8 }}>{label.toUpperCase()}</Text>
        <Text style={{ color: palette.ink, fontSize: 12, fontWeight: '900' }} numberOfLines={layout === 'wide' ? 1 : undefined}>{value}</Text>
      </View>
    </View>
  );
}

const profileStylesVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  identity: { flex: 1, minWidth: 0 },
  stackedIdentity: { alignSelf: 'stretch', minWidth: 0 },
  complianceWrap: { flexWrap: 'wrap' },
  complianceStack: { flexDirection: 'column' },
  compChipWrap: { flexBasis: '46%', flexGrow: 1, flexShrink: 0 },
  compChipStack: { flex: 0, alignSelf: 'stretch' },
  compliance: { flexDirection: 'row', gap: 8, marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: palette.line },
  compChip: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
}); });
