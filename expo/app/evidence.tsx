import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, legacyColor, type Palette } from '@/constants/appearance';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  Camera,
  Check,
  CircleGauge,
  Fingerprint,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react-native';
import { ActionButton, Card, LiveDot, Pill, ProgressBar, ScanSweep, Screen, SectionTitle, getUiStyles } from '@/components/ui';
import { SignatureSession, type SignatureCapture } from '@/components/SignatureSession';
import { suggestedSigner } from '@/utils/signingSession';

import { LocalizedText as Text } from '@/components/LocalizedText';
import { useEcosystem } from '@/providers/ecosystem';
import { manifestVehicles, isCameraVerified } from '@/utils/vehicleVin';
import { vehiclePickupReadiness } from '@/utils/vehiclePickupReadiness';
import { useVinSecurity } from '@/providers/vinSecurity';
import { ADDITIONAL_PHOTO_SLOT, groupDamage } from '@/utils/inspectionEvidence';
import { useLanguage } from '@/providers/language';
import { useShipmentEvidence } from '@/providers/evidence';
import { shareSignedTransportDocument } from '@/services/signedTransportShare';
import {
  buildReadinessInput,
  computeReadiness,
  damageCategoryLabel,
  DAMAGE_CATEGORIES,
  DAMAGE_SEVERITIES,
  slotsForPhase,
  isFreightShipment,
  type DamageCategory,
  type DamageSeverity,
  type EvidencePhase,
} from '@/utils/evidence';

type Tone = 'cyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple';

function toneColor(tone: Tone, palette: Palette = appearanceTokens('tactical').palette): string {
  return (palette as Record<string, string>)[tone] ?? palette.cyan;
}

export default function EvidenceScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const { t } = useLanguage();
  const params = useLocalSearchParams<{ id?: string; phase?: string; vin?: string }>();
  const { activeShipment, updateShipmentStatus, selectShipment } = useEcosystem();
  const { verificationsForShipment } = useVinSecurity();

  const shipmentId = params.id ? String(params.id) : activeShipment?.id;
  const shipment = activeShipment?.id === shipmentId ? activeShipment : undefined;

  const evidenceApi = useShipmentEvidence(shipmentId, shipment?.loadNumber ?? shipmentId);
  const {
    evidence,
    damage,
    signatures,
    custody,
    odometer,
    status,
    capturePhoto,
    captureAdditionalPhoto,
    addDamage,
    saveSignature,
    saveOdometer,
    deleteEvidence,
    deleteDamage,
    completePhase,
    generateClaimsPackage,
  } = evidenceApi;

  const [phase, setPhase] = useState<'pickup' | 'delivery'>(
    params.phase === 'delivery' ? 'delivery' : 'pickup',
  );
  const [busySlot, setBusySlot] = useState<string | null>(null);
  const [odometerInput, setOdometerInput] = useState<string>('');
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [signatureLandscape, setSignatureLandscape] = useState(false);
  const [contactSuggestion, setContactSuggestion] = useState('');
  const signatureContext = useRef<{ shipmentId: string; phase: 'pickup' | 'delivery' } | null>(null);
  const currentSignatureContext = useRef({ shipmentId, phase });
  currentSignatureContext.current = { shipmentId, phase };
  const closeSignature = useCallback(() => {
    signatureContext.current = null;
    setSignatureLandscape(false);
    setSignatureOpen(false);
  }, []);
  const [podConfirmed, setPodConfirmed] = useState<boolean>(false);
  const [completing, setCompleting] = useState<boolean>(false);
  const completingRef = useRef(false);

  // Damage modal state
  const [damageOpen, setDamageOpen] = useState<boolean>(false);
  const [damageCategory, setDamageCategory] = useState<DamageCategory>('scratch');
  const [damageSeverity, setDamageSeverity] = useState<DamageSeverity>('minor');
  const [damageNotes, setDamageNotes] = useState<string>('');
  const [addingDamage, setAddingDamage] = useState<boolean>(false);
  const [extraNotes, setExtraNotes] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [discardPending, setDiscardPending] = useState<{ id: string; kind: 'evidence' | 'damage'; phase: 'pickup' | 'delivery' } | null>(null);
  const captureLock = useRef(false);

  const freight = isFreightShipment(shipment);
  const vehicles = useMemo(() => manifestVehicles(shipment), [shipment]);
  const [vehicleIndex, setVehicleIndex] = useState(() => Math.max(0, vehicles.findIndex(v => v.vin === params.vin)));
  const selectedVin = vehicles[vehicleIndex]?.vin ?? '';
  const scanRecords = shipmentId ? verificationsForShipment(shipmentId) : [];
  const hasVehicles = vehicles.length > 0;

  const vin = useMemo(() => {
    if (!shipmentId) return { verified: false, blocked: false, label: 'Pending' };
    const list = verificationsForShipment(shipmentId);
    const blocked = list.some((v) => v.status === 'blocked');
    const verified = list.some((v) => v.status === 'verified');
    const mismatch = list.some((v) => v.status === 'mismatch');
    return {
      verified,
      blocked,
      label: blocked ? 'Blocked' : verified ? 'Verified' : mismatch ? 'Mismatch' : 'Pending',
    };
  }, [shipmentId, verificationsForShipment]);

  const sig = signatures[phase === 'pickup' ? 'dealer' : 'customer'];
  const odoValue = phase === 'pickup' ? odometer.pickup : odometer.delivery;
  const phaseRecorded = phase === 'pickup' ? !!shipment?.pickupEvidenceComplete : !!shipment?.deliveryEvidenceComplete;
  const inspectionVin = freight ? null : selectedVin || null;
  const inspectionBusy = !!busySlot || addingDamage || completing;
  const canCaptureInspection = !!shipment && !phaseRecorded && !inspectionBusy;

  const readiness = useMemo(() => {
    if (!freight && phase === 'pickup') {
      return vehiclePickupReadiness(shipment, scanRecords, evidence,
        sig, odoValue);
    }
    const input = buildReadinessInput(
      phase,
      evidence,
      sig,
      {
        odometerValue: odoValue,
        hasVehicles,
        vinVerified: vin.verified,
        vinBlocked: vin.blocked,
        podConfirmed,
      },
    );
    return computeReadiness(phase, input, freight);
  }, [phase, evidence, sig, odoValue, hasVehicles, vin, podConfirmed, freight, shipment, scanRecords]);

  const slots = slotsForPhase(phase, freight);

  /** Most-recent captured record for a slot in the current phase. */
  const recordForSlot = useCallback(
    (slotKey: string) => {
      const existing = evidence.find((e) => e.phase === phase && e.slot === slotKey &&
        (freight || phase !== 'pickup' || e.vehicleVin === selectedVin));
      if (existing || freight || phase !== 'pickup' || slotKey !== 'vinPlate' || !isCameraVerified(selectedVin, scanRecords)) return existing;
      const photo = scanRecords.find(r => r.expectedVin === selectedVin &&
        (r.scanMethod === 'camera-barcode' || r.scanMethod === 'camera-ocr') && r.status === 'verified')?.photos?.[0];
      return photo ? { id: 'vin-scan-' + selectedVin, phase: 'pickup' as const, slot: 'vinPlate', vehicleVin: selectedVin, attachment: photo, meta: null } : undefined;
    },
    [evidence, phase, freight, selectedVin, scanRecords],
  );

  const onCapture = useCallback(
    async (slotKey: string) => {
      if (!shipmentId || phaseRecorded || captureLock.current || completingRef.current) return;
      if (!freight && phase === 'pickup' && !isCameraVerified(selectedVin, scanRecords)) {
        Alert.alert(t("Scan VIN first"), t("Verify this vehicle with the camera before capturing pickup photos."));
        return;
      }
      captureLock.current = true;
      setBusySlot(slotKey);
      try {
        const previous = recordForSlot(slotKey);
        const replaceId = previous && !previous.id.startsWith('vin-scan-') ? previous.id : undefined;
        await capturePhoto(phase, slotKey, !freight && phase === 'pickup' ? selectedVin : undefined, replaceId);
      } catch (e) {
        Alert.alert(t("Capture failed"), e instanceof Error ? e.message : t("Could not capture photo."));
      } finally {
        captureLock.current = false;
        setBusySlot(null);
      }
    },
    [shipmentId, capturePhoto, phase, freight, selectedVin, scanRecords, phaseRecorded, recordForSlot, t],
  );

  const onDeletePhoto = useCallback((recordId: string, kind: 'evidence' | 'damage' = 'evidence') => {
    if (phaseRecorded || captureLock.current || completingRef.current) return;
    setDiscardPending({ id: recordId, kind, phase });
  }, [phase, phaseRecorded]);

  const confirmDiscard = useCallback(async () => {
    if (!discardPending || captureLock.current || completingRef.current) return;
    captureLock.current = true;
    setBusySlot('discarding');
    try {
      const { id, kind, phase: draftPhase } = discardPending;
      await (kind === 'damage' ? deleteDamage(id, draftPhase) : deleteEvidence(id, draftPhase));
      setDiscardPending(null);
    } catch (e) {
      setDiscardPending(null);
      Alert.alert(t('Could not remove photo'), e instanceof Error ? e.message : t('Try again.'));
    } finally {
      captureLock.current = false;
      setBusySlot(null);
    }
  }, [discardPending, deleteEvidence, deleteDamage, t]);

  const onSaveOdometer = useCallback(async () => {
    const value = parseInt(odometerInput.replace(/[^0-9]/g, ''), 10);
    if (!value || Number.isNaN(value)) {
      Alert.alert(t("Invalid reading"), t("Enter the odometer mileage as a number."));
      return;
    }
    Haptics.selectionAsync().catch(() => {});
    await saveOdometer(phase, value);
    setOdometerInput('');
  }, [odometerInput, saveOdometer, phase, t]);

  // Preserve Build 10's proven signing session and use the current evidence persistence.
  const persistSignature = useCallback(async (capture: SignatureCapture) => {
    const opened = signatureContext.current;
    const current = currentSignatureContext.current;
    if (!opened || !current.shipmentId || opened.shipmentId !== current.shipmentId ||
      opened.phase !== current.phase || capture.type !== (opened.phase === 'pickup' ? 'dealer' : 'customer')) {
      throw new Error(t('Shipment changed. Open the signature pad again.'));
    }
    const saved = await saveSignature(capture);
    if (!saved) throw new Error('Sign in and select a shipment before saving.');
  }, [saveSignature, t]);

  const onAddDamage = useCallback(async (existing?: (typeof damage)[number], replace = false) => {
    if (!canCaptureInspection || captureLock.current || completingRef.current) return;
    captureLock.current = true;
    setAddingDamage(true);
    try {
      const result = await addDamage({
        phase,
        category: existing?.category ?? damageCategory,
        severity: existing?.severity ?? damageSeverity,
        notes: existing ? (existing.notes ?? undefined) : (damageNotes.trim() || undefined),
        vehicleVin: inspectionVin,
        damageGroupId: existing ? (existing.damageGroupId ?? existing.id) : undefined,
        damageAnchorId: existing?.id,
        replaceId: replace ? existing?.id : undefined,
      });
      if (result && !existing) {
        setDamageOpen(false);
        setDamageNotes('');
        setDamageCategory('scratch');
        setDamageSeverity('minor');
      }
    } catch (e) {
      Alert.alert(t("Could not log damage"), e instanceof Error ? e.message : t("Try again."));
    } finally {
      captureLock.current = false;
      setAddingDamage(false);
    }
  }, [addDamage, phase, damageCategory, damageSeverity, damageNotes, inspectionVin, canCaptureInspection, t]);

  const onExtraPhoto = useCallback(async (existing?: (typeof evidence)[number]) => {
    if (!canCaptureInspection || captureLock.current || completingRef.current) return;
    captureLock.current = true;
    setBusySlot(ADDITIONAL_PHOTO_SLOT);
    try {
      const result = await captureAdditionalPhoto(phase, inspectionVin, existing ? (existing.notes ?? '') : extraNotes, existing?.id);
      if (result && !existing) setExtraNotes('');
    } catch (e) {
      Alert.alert(t("Capture failed"), e instanceof Error ? e.message : t("Could not capture photo."));
    } finally {
      captureLock.current = false;
      setBusySlot(null);
    }
  }, [canCaptureInspection, captureAdditionalPhoto, phase, inspectionVin, extraNotes, t]);

  const onComplete = useCallback(async () => {
    if (!shipmentId) return;
    // Idempotency guard — prevent duplicate submissions from repeated taps.
    if (completingRef.current || captureLock.current) return;
    const alreadyComplete = phase === 'pickup'
      ? !!shipment?.pickupEvidenceComplete : !!shipment?.deliveryEvidenceComplete;
    const alreadyAdvanced = phase === 'pickup'
      ? ['In Transit', 'Delivered', 'Completed'].includes(shipment?.status ?? '')
      : ['Delivered', 'Completed'].includes(shipment?.status ?? '');
    if (alreadyComplete && alreadyAdvanced) {
      void selectShipment(shipmentId).catch(() => {});
      router.replace('/(tabs)/trips' as never);
      return;
    }
    if (!alreadyComplete && !readiness.complete) {
      Alert.alert(t("Evidence incomplete"), `Still required:\n• ${readiness.missing.join('\n• ')}`);
      return;
    }
    completingRef.current = true;
    setCompleting(true);
    try {
      if (!alreadyComplete) {
        await completePhase(phase, {
          photoCount: evidence.filter((e) => e.phase === phase).length,
          damageCount: groupDamage(damage.filter((d) => d.phase === phase)).length,
          cargoWorkflow: freight ? 'freight' : 'auto',
        });
      }
      if (phase === 'delivery') {
        await generateClaimsPackage();
        if (!alreadyAdvanced) await updateShipmentStatus(shipmentId, 'Delivered');
      } else {
        // Pickup secured → cargo is loaded. Advance straight to the delivery
        // leg ('In Transit') so navigation auto-switches to the delivery
        // target. 'En Route' would keep the shipment on the pickup leg and
        // strand the driver until a manual status advance.
        if (!alreadyAdvanced) await updateShipmentStatus(shipmentId, 'In Transit');
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // Navigate explicitly so the return does not depend on alert callbacks
      // or browser history.
      void selectShipment(shipmentId).catch(() => {});
      router.replace('/(tabs)/trips' as never);
      // Document sharing is optional and never part of the completion transaction.
      const kind = phase === 'pickup' ? 'bol' : 'pod';
      Alert.alert(t(phase === 'pickup' ? 'Pickup complete' : 'Delivery complete'), t('Share the signed transportation document now, or return to Trips to share later.'), [
        { text: t('Later'), style: 'cancel' },
        { text: t(phase === 'pickup' ? 'Share signed BOL' : 'Share signed POD'), onPress: () => {
          void shareSignedTransportDocument(shipmentId, kind).catch(error => Alert.alert(t('Document not shared'), error instanceof Error ? error.message : t('Try sharing again from Trips.')));
        } },
      ]);
    } catch (e) {
      Alert.alert(t("Could not complete"), e instanceof Error ? e.message : t("Try again."));
    } finally {
      completingRef.current = false;
      setCompleting(false);
    }
  }, [shipmentId, phase, shipment?.pickupEvidenceComplete, shipment?.deliveryEvidenceComplete, shipment?.status, freight, readiness, completePhase, evidence, damage, generateClaimsPackage, updateShipmentStatus, selectShipment, router, t]);

  if (!shipmentId) {
    return (
      <Screen>
        <ScrollView contentContainerStyle={[styles.content, styles.centered]}>
          <Card>
            <Text style={{ color: palette.ink, fontWeight: '900', fontSize: 16 }}>No active shipment</Text>
            <Text style={styles.muted}>Accept a load to begin vehicle evidence capture and chain-of-custody protection.</Text>
            <View style={{ marginTop: 12 }}>
              <ActionButton label="Go to Trips" tone="blue" onPress={() => router.push('/(tabs)/trips' as never)} />
            </View>
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  const accent = phase === 'pickup' ? palette.cyan : palette.purple;
  const phaseDamage = damage.filter(d => d.phase === phase);
  const vehicleDamage = groupDamage(phaseDamage.filter(d => (d.vehicleVin ?? null) === inspectionVin));
  const unlinkedDamage = !freight && inspectionVin ? phaseDamage.filter(d => !d.vehicleVin) : [];
  const extraPhotos = evidence.filter(e => e.phase === phase && e.slot === ADDITIONAL_PHOTO_SLOT && (e.vehicleVin ?? null) === inspectionVin);
  const draftPhotoActions = (retake: () => void, remove: () => void) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
    <Pressable accessibilityRole="button" disabled={!canCaptureInspection} onPress={retake} style={{ flexDirection: 'row', gap: 5, alignItems: 'center', padding: 8 }}>
      <RotateCcw color={palette.cyan} size={16} /><Text style={{ color: palette.cyan, fontWeight: '800' }}>Retake</Text>
    </Pressable>
    <Pressable accessibilityRole="button" disabled={!canCaptureInspection} onPress={remove} style={{ flexDirection: 'row', gap: 5, alignItems: 'center', padding: 8 }}>
      <Trash2 color={palette.red} size={16} /><Text style={{ color: palette.red, fontWeight: '800' }}>Remove</Text>
    </Pressable>
  </View>;
  const pickupDamage = phase === 'delivery' ? groupDamage(damage.filter(d => d.phase === 'pickup' && (d.vehicleVin ?? null) === inspectionVin)) : [];
  const renderPhoto = (url: string, key: string) => <Pressable key={key} accessibilityRole="button" accessibilityLabel={t('View photo')} onPress={() => setPreviewUrl(url)}>
    <Image source={{ uri: url }} style={{ width: 78, height: 78, borderRadius: 8 }} />
  </Pressable>;
  const signaturePhotosReady = freight || (phase === 'pickup'
    ? vehicles.length > 0 && vehicles.every(v => isCameraVerified(v.vin, scanRecords) &&
        slots.every(slot => slot.key === 'vinPlate' || evidence.some(e =>
          e.phase === 'pickup' && e.slot === slot.key && e.vehicleVin === v.vin)))
    : slots.every(slot => evidence.some(e => e.phase === 'delivery' && e.slot === slot.key)));
  const openSignature = () => {
    if (!signaturePhotosReady || !shipmentId || signatureOpen) return;
    setContactSuggestion(suggestedSigner(shipment, phase));
    signatureContext.current = { shipmentId, phase };
    setSignatureLandscape(false);
    setSignatureOpen(true);
  };

  return (
    <Screen>
      <Stack.Screen options={{
        orientation: signatureOpen && signatureLandscape ? 'landscape' : 'portrait_up',
        headerShown: !signatureOpen,
        gestureEnabled: !signatureOpen,
      }} />
      <ScrollView contentContainerStyle={[styles.content, styles.centered]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" scrollEnabled={!signatureOpen} importantForAccessibility={signatureOpen ? "no-hide-descendants" : "auto"}>
        {/* Phase toggle */}
        <View style={{ flexDirection: 'row', gap: 8, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.6)'), borderRadius: 16, padding: 5, borderWidth: 1, borderColor: palette.hairline }}>
          {(['pickup', 'delivery'] as const).map((p) => {
            const active = phase === p;
            const c = p === 'pickup' ? palette.cyan : palette.purple;
            return (
              <Pressable
                key={p}
                disabled={inspectionBusy || damageOpen}
                onPress={() => { Haptics.selectionAsync().catch(() => {}); setExtraNotes(''); setPhase(p); }}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 12, alignItems: 'center', backgroundColor: active ? `${c}22` : 'transparent', borderWidth: 1, borderColor: active ? `${c}66` : 'transparent' }}
              >
                <Text style={{ color: active ? c : palette.chromeMuted, fontWeight: '900', fontSize: 13, letterSpacing: 0.6, textTransform: 'uppercase' }}>
                  {p === 'pickup' ? 'Pickup' : 'Delivery'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Readiness header */}
        <Card style={{ borderColor: accent, borderWidth: 1.4 }}>
          <ScanSweep tone={phase === 'pickup' ? 'cyan' : 'purple'} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <LiveDot tone={phase === 'pickup' ? 'cyan' : 'purple'} size={6} />
            <Text style={{ flex: 1, color: accent, fontWeight: '900', fontSize: 11, letterSpacing: 1.2 }}>
              {phase === 'pickup' ? 'PICKUP' : 'DELIVERY'} EVIDENCE • {shipmentId}
            </Text>
            <Pill label={readiness.complete ? 'Ready' : `${readiness.satisfied}/${readiness.total}`} color={readiness.complete ? palette.green : palette.yellow} />
          </View>
          <Text style={{ color: palette.ink, fontSize: 22, fontWeight: '900', marginTop: 10, letterSpacing: -0.4 }}>
            {Math.round(readiness.progress * 100)}% Complete
          </Text>
          <Text style={styles.muted} numberOfLines={1}>
            {shipment?.origin?.city ?? 'Pickup'} → {shipment?.destination?.city ?? 'Delivery'} • {freight ? 'Freight' : shipment?.vehicles ?? 'Vehicle'}
          </Text>
          <View style={{ marginTop: 12 }}>
            <ProgressBar progress={readiness.progress} tone={readiness.complete ? 'green' : 'cyan'} height={8} />
          </View>
          {readiness.missing.length > 0 ? (
            <View style={{ marginTop: 12, gap: 5 }}>
              <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' }}>Missing</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {readiness.missing.map((m) => (
                  <View key={m} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: `${palette.yellow}14`, borderWidth: 1, borderColor: `${palette.yellow}44` }}>
                    <X color={palette.yellow} size={10} />
                    <Text style={{ color: palette.yellow, fontSize: 10, fontWeight: '800' }}>{m}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </Card>

        {!freight && (phase === 'pickup' || vehicles.length > 0) ? <Card>
          <SectionTitle title={phase === 'pickup' ? 'Pickup vehicles' : 'Select vehicle for additional evidence'} />
          {vehicles.length === 0 ? <Text style={styles.muted}>No vehicle VINs on the manifest. Contact dispatch.</Text> :
            vehicles.map((v, i) => <Pressable key={v.vin + i} disabled={inspectionBusy || damageOpen} onPress={() => { setExtraNotes(''); setVehicleIndex(i); }}
              style={{ padding: 12, borderWidth: 1, borderColor: i === vehicleIndex ? palette.cyan : palette.hairline, borderRadius: 10, marginTop: 6 }}>
              <Text style={{ color: palette.ink, fontWeight: '800' }}>Vehicle {i + 1} · {v.year} {v.make} {v.model}</Text>
              <Text style={styles.muted}>{v.vin} · {phase === 'delivery' ? (i === vehicleIndex ? t('Selected') : '') : isCameraVerified(v.vin, scanRecords) ? 'VIN scanned' : 'Scan required'}</Text>
            </Pressable>)}
          {selectedVin && phase === 'pickup' && !phaseRecorded ? <ActionButton label="Scan selected vehicle VIN" tone="blue" icon={Fingerprint}
            onPress={() => router.push({ pathname: '/vin-security', params: { shipmentId, vin: selectedVin } } as never)} /> : null}
        </Card> : null}

        {/* Photo slots */}
        <SectionTitle title={freight ? 'Freight Photos' : 'Condition Photos'} action={status === 'loading' ? 'Syncing…' : 'Camera'} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {slots.map((slot) => {
            const rec = recordForSlot(slot.key);
            const captured = !!rec;
            const Icon = slot.icon;
            const busy = busySlot === slot.key;
            return (
              <Pressable
                key={slot.key}
                onPress={() => onCapture(slot.key)}
                disabled={inspectionBusy || phaseRecorded}
                style={{ width: '48%' }}
              >
                <Card style={{ padding: 0, overflow: 'hidden', borderColor: captured ? `${palette.green}55` : palette.hairline, minHeight: 132 }}>
                  <View style={{ height: 96, backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.6)'), alignItems: 'center', justifyContent: 'center' }}>
                    {captured && rec?.attachment.url ? (
                      <Image source={{ uri: rec.attachment.url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                    ) : (
                      <View style={{ alignItems: 'center', gap: 6 }}>
                        <Icon color={busy ? palette.cyan : palette.chromeMuted} size={22} />
                        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800' }}>{busy ? 'Capturing…' : 'Tap to capture'}</Text>
                      </View>
                    )}
                    {captured ? (
                      <View style={{ position: 'absolute', top: 8, left: 8, width: 22, height: 22, borderRadius: 11, backgroundColor: palette.green, alignItems: 'center', justifyContent: 'center' }}>
                        <Check color={palette.white} size={13} />
                      </View>
                    ) : null}
                    {captured && !phaseRecorded && !rec?.id.startsWith('vin-scan-') ? (
                      <View style={{ position: 'absolute', top: 6, right: 6, flexDirection: 'row', gap: 6 }}>
                        <Pressable onPress={() => onCapture(slot.key)} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.7)'), alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.hairline }}>
                          <RotateCcw color={palette.cyan} size={13} />
                        </Pressable>
                        <Pressable onPress={() => rec && onDeletePhoto(rec.id)} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.7)'), alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: `${palette.red}55` }}>
                          <Trash2 color={palette.red} size={13} />
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                  <View style={{ padding: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icon color={captured ? palette.green : accent} size={13} />
                    <Text style={{ flex: 1, color: palette.chrome, fontSize: 12, fontWeight: '900' }} numberOfLines={1}>{slot.label}</Text>
                    {rec?.meta?.gps ? <LiveDot tone="green" size={4} /> : null}
                  </View>
                </Card>
              </Pressable>
            );
          })}
        </View>

        {!freight && <>
        {/* Odometer */}
        <SectionTitle title="Odometer Reading" />
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <CircleGauge color={accent} size={18} />
            <Text style={{ flex: 1, color: palette.chrome, fontWeight: '900', fontSize: 14 }}>
              {odoValue != null ? `${odoValue.toLocaleString()} mi recorded` : 'Enter mileage'}
            </Text>
            {odoValue != null ? <Pill label="Saved" color={palette.green} /> : null}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            <TextInput
              value={odometerInput}
              onChangeText={setOdometerInput}
              placeholder={odoValue != null ? String(odoValue) : t("e.g. 48210")}
              placeholderTextColor={palette.chromeMuted}
              keyboardType="number-pad"
              style={{ flex: 1, color: palette.ink, fontWeight: '800', fontSize: 15, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: palette.hairline, backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.5)') }}
            />
            <Pressable onPress={onSaveOdometer} style={({ pressed }) => ({ paddingHorizontal: 18, justifyContent: 'center', borderRadius: 12, backgroundColor: `${accent}22`, borderWidth: 1, borderColor: `${accent}66`, opacity: pressed ? 0.8 : 1 })}>
              <Text style={{ color: accent, fontWeight: '900', fontSize: 13 }}>Save</Text>
            </Pressable>
          </View>
          <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700', marginTop: 8 }}>Also capture the Odometer photo above for the claim record.</Text>
        </Card>

        </>}

        {/* VIN (pickup only) */}
        {!freight && phase === 'pickup' && hasVehicles ? (
          <>
            <SectionTitle title="VIN Verification" />
            <Card style={{ borderColor: vin.blocked ? palette.red : vin.verified ? `${palette.green}55` : palette.hairline, borderWidth: vin.blocked ? 1.5 : 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Fingerprint color={vin.blocked ? palette.red : vin.verified ? palette.green : palette.yellow} size={20} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.ink, fontWeight: '900', fontSize: 14 }}>VIN {vin.label}</Text>
                  <Text style={{ color: palette.chromeMuted, fontWeight: '700', fontSize: 11, marginTop: 2 }}>
                    {vin.blocked ? 'Pickup blocked — mismatch escalated to Risk + HQ.' : vin.verified ? 'VIN matched against shipment manifest.' : 'Scan each vehicle VIN against the manifest.'}
                  </Text>
                </View>
                <Pill label={vin.label} color={vin.blocked ? palette.red : vin.verified ? palette.green : palette.yellow} />
              </View>
              <View style={{ marginTop: 12 }}>
                <ActionButton label="Open VIN Security" tone="black" icon={Fingerprint} onPress={() => router.push({ pathname: '/vin-security', params: { shipmentId, vin: selectedVin } } as never)} />
              </View>
            </Card>
          </>
        ) : null}

        {/* Optional evidence — independent of the required photo matrix */}
        <SectionTitle title="Additional Photos" />
        <Card>
          <Text style={styles.muted}>Optional photos for broker requests, special conditions, or extra proof. They do not replace required photos.</Text>
          {inspectionVin ? <Text style={styles.muted}>VIN {inspectionVin}</Text> : null}
          {extraPhotos.map(e => <View key={e.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 10 }}>
            {renderPhoto(e.attachment.url, e.id)}
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.ink, fontWeight: '800' }}>{e.notes || t('Additional photo')}</Text>
              <Text style={styles.muted}>{e.meta?.capturedAt ? new Date(e.meta.capturedAt).toLocaleString() : ''}</Text>
              <Text style={styles.muted}>{t(e.meta?.gps ? 'GPS recorded' : 'No GPS fix')}</Text>
              {!phaseRecorded && draftPhotoActions(() => onExtraPhoto(e), () => onDeletePhoto(e.id))}
            </View>
          </View>)}
          {!phaseRecorded && <View style={{ gap: 8, marginTop: 12 }}>
            <TextInput value={extraNotes} onChangeText={setExtraNotes} maxLength={500}
              placeholder={t('Photo description (optional)')} placeholderTextColor={palette.chromeMuted}
              editable={!inspectionBusy} style={{ color: palette.ink, padding: 12, borderWidth: 1, borderColor: palette.hairline, borderRadius: 10 }} />
            <ActionButton label={busySlot === ADDITIONAL_PHOTO_SLOT ? 'Capturing…' : 'Add Additional Photo'} tone="blue" icon={Camera} disabled={!canCaptureInspection} onPress={() => onExtraPhoto()} />
          </View>}
        </Card>

        {/* Damage — one record per camera shot, group by incident; draft corrections are audited */}
        <SectionTitle title="Damage Documentation" />
        <Card>
          <Text style={styles.muted}>{phase === 'pickup' ? 'Record existing damage before loading.' : 'Record condition at delivery and compare with pickup photos.'}</Text>
          {inspectionVin ? <Text style={styles.muted}>VIN {inspectionVin}</Text> : null}
          {vehicleDamage.length === 0 && <Text style={styles.muted}>No damage documented for this selection.</Text>}
          {vehicleDamage.map(group => {
            const d = group[0];
            const sevTone = d.severity === 'severe' ? palette.red : d.severity === 'moderate' ? palette.yellow : palette.green;
            return <View key={d.id} style={{ gap: 8, paddingVertical: 10, borderTopWidth: 1, borderTopColor: palette.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ flex: 1, color: palette.ink, fontWeight: '900' }}>{damageCategoryLabel(d.category)}</Text>
                <Pill label={d.severity} color={sevTone} />
              </View>
              {d.notes ? <Text style={styles.muted}>{d.notes}</Text> : null}
              {group.map(shot => <View key={shot.id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                {(shot.photos ?? []).map((photo, i) => renderPhoto(photo.url, shot.id + i))}
                <View style={{ flex: 1, minWidth: 100 }}>
                  <Text style={styles.muted}>{shot.meta?.capturedAt ? new Date(shot.meta.capturedAt).toLocaleString() : ''}</Text>
                  <Text style={styles.muted}>{t(shot.meta?.gps ? 'GPS recorded' : 'No GPS fix')}</Text>
                  {!phaseRecorded && shot.photos?.length === 1 && draftPhotoActions(() => onAddDamage(shot, true), () => onDeletePhoto(shot.id, 'damage'))}
                </View>
              </View>)}
              {!phaseRecorded && <ActionButton label="Add Another Damage Photo" tone="black" icon={Plus} disabled={!canCaptureInspection} onPress={() => onAddDamage(d)} />}
            </View>;
          })}
          {unlinkedDamage.length > 0 && <View style={{ gap: 6 }}>
            <Text style={styles.muted}>Older damage records without a VIN</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {unlinkedDamage.flatMap(d => (d.photos ?? []).map((photo, i) => renderPhoto(photo.url, d.id + i)))}
            </View>
          </View>}
          {!phaseRecorded && <View style={{ marginTop: 12 }}>
            <ActionButton label="Capture Damage" tone="red" icon={Plus} disabled={!canCaptureInspection} onPress={() => setDamageOpen(true)} />
          </View>}
          {phaseRecorded && <Text style={styles.muted}>Inspection completed. Saved evidence is read-only here.</Text>}
        </Card>
        {pickupDamage.length > 0 && <>
          <SectionTitle title="Pickup Damage Reference" />
          <Card>
            {pickupDamage.map(group => <View key={group[0].id} style={{ gap: 6, paddingVertical: 8 }}>
              <Text style={{ color: palette.ink, fontWeight: '800' }}>{damageCategoryLabel(group[0].category)}</Text>
              {group[0].notes ? <Text style={styles.muted}>{group[0].notes}</Text> : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {group.flatMap(d => (d.photos ?? []).map((photo, i) => renderPhoto(photo.url, d.id + i)))}
              </View>
            </View>)}
          </Card>
        </>}

        {/* Signature */}
        <SectionTitle title={freight ? 'Signature (optional)' : phase === 'pickup' ? 'Dealer Signature' : 'Customer Signature'} />
        <Card>
          {sig ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <ShieldCheck color={palette.green} size={18} />
              <Text style={{ flex: 1, color: palette.ink, fontWeight: '900' }}>Signed by {sig.signerName}</Text>
              <Pill label="Captured" color={palette.green} />
            </View>
          ) : null}
          {!signaturePhotosReady ? <Text style={styles.muted}>{phase === 'pickup' ? 'Complete VIN verification and required photos to open the signature pad.' : 'Complete required delivery photos to open the signature pad.'}</Text> : null}
          <View style={{ marginTop: 12 }}>
            <ActionButton label={sig ? 'Open signature to re-sign' : 'Open Signature Pad'} tone="blue" icon={Check}
              disabled={!signaturePhotosReady} onPress={openSignature} />
          </View>
        </Card>

        {/* POD confirmation (delivery only) */}
        {phase === 'delivery' ? (
          <>
            <SectionTitle title={freight ? 'Proof of Delivery (optional confirmation)' : 'Proof of Delivery'} />
            <Pressable onPress={() => { Haptics.selectionAsync().catch(() => {}); setPodConfirmed((v) => !v); }}>
              <Card style={{ borderColor: podConfirmed ? `${palette.green}66` : palette.hairline }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: podConfirmed ? palette.green : 'transparent', borderWidth: 1.5, borderColor: podConfirmed ? palette.green : palette.hairline }}>
                    {podConfirmed ? <Check color={palette.white} size={16} /> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: palette.ink, fontWeight: '900', fontSize: 14 }}>Confirm Proof of Delivery</Text>
                    <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700' }}>{freight ? 'Confirm freight handoff with the receiver.' : 'Vehicle handed off and inspected with the customer.'}</Text>
                  </View>
                </View>
              </Card>
            </Pressable>
          </>
        ) : null}

        {/* Complete */}
        <View style={{ marginTop: 8 }}>
          <ActionButton
            label={completing ? 'Securing…' : phaseRecorded ? 'Sync completed phase' : readiness.complete ? (phase === 'pickup' ? 'Complete Pickup Evidence' : 'Complete Delivery Evidence') : `${readiness.satisfied}/${readiness.total} required`}
            tone={readiness.complete || phaseRecorded ? 'blue' : 'black'}
            icon={ShieldCheck}
            disabled={inspectionBusy}
            onPress={onComplete}
          />
        </View>

        {/* Chain of custody */}
        {custody.length > 0 ? (
          <>
            <SectionTitle title="Chain of Custody" action={`${custody.length} events`} />
            <Card>
              {custody.slice(0, 6).map((c, i) => (
                <View key={c.id} style={{ flexDirection: 'row', gap: 10, paddingVertical: 8, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: palette.line, alignItems: 'center' }}>
                  <LiveDot tone="cyan" size={5} />
                  <Text style={{ flex: 1, color: palette.chrome, fontWeight: '800', fontSize: 12 }} numberOfLines={1}>{c.title}</Text>
                  {c.detail ? <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '700' }} numberOfLines={1}>{c.detail}</Text> : null}
                </View>
              ))}
            </Card>
          </>
        ) : null}

        <View style={{ height: 60 }} />
      </ScrollView>

      {/* Keep signing in the existing Android view hierarchy. */}
      {signatureOpen ? <SignatureSession
        phase={signatureContext.current?.phase ?? phase}
        contactSuggestion={contactSuggestion}
        freight={freight}
        onLandscapeChange={setSignatureLandscape}
        onClose={closeSignature}
        onSave={persistSignature}
      /> : null}

      {/* Damage capture modal */}
      <Modal visible={damageOpen} transparent animationType="slide" onRequestClose={() => { if (!addingDamage) setDamageOpen(false); }}>
        <View style={{ flex: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(2,6,14,0.8)'), justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: palette.abyss, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, borderWidth: 1, borderColor: palette.hairline, gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ flex: 1, color: palette.ink, fontWeight: '900', fontSize: 18 }}>Document Damage</Text>
              <Pressable disabled={addingDamage} onPress={() => setDamageOpen(false)} style={{ padding: 4 }}>
                <X color={palette.chromeMuted} size={22} />
              </Pressable>
            </View>

            {inspectionVin ? <Text style={styles.muted}>VIN {inspectionVin}</Text> : null}
            <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' }}>Category</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {DAMAGE_CATEGORIES.map((c) => {
                const active = damageCategory === c.key;
                return (
                  <Pressable key={c.key} onPress={() => setDamageCategory(c.key)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: active ? palette.cyan : palette.hairline, backgroundColor: active ? `${palette.cyan}22` : 'transparent' }}>
                    <Text style={{ color: active ? palette.cyan : palette.chromeMuted, fontWeight: '800', fontSize: 12 }}>{c.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' }}>Severity</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {DAMAGE_SEVERITIES.map((s) => {
                const active = damageSeverity === s.key;
                const c = toneColor(s.tone as Tone, palette);
                return (
                  <Pressable key={s.key} onPress={() => setDamageSeverity(s.key)} style={{ flex: 1, paddingVertical: 11, borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: active ? c : palette.hairline, backgroundColor: active ? `${c}22` : 'transparent' }}>
                    <Text style={{ color: active ? c : palette.chromeMuted, fontWeight: '900', fontSize: 13 }}>{s.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              maxLength={500}
              editable={!addingDamage}
              value={damageNotes}
              onChangeText={setDamageNotes}
              placeholder={t("Notes (location, extent, etc.)")}
              placeholderTextColor={palette.chromeMuted}
              multiline
              style={{ color: palette.ink, fontWeight: '700', fontSize: 14, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: palette.hairline, backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.5)'), minHeight: 70, textAlignVertical: 'top' }}
            />

            <ActionButton label={addingDamage ? 'Opening camera…' : 'Capture Photo & Log'} tone="red" icon={Camera} disabled={addingDamage} onPress={() => onAddDamage()} />
          </View>
        </View>
      </Modal>
      <Modal visible={!!discardPending} transparent animationType="fade" onRequestClose={() => { if (busySlot !== 'discarding') setDiscardPending(null); }}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: legacyColor(appearanceMode, 'rgba(2,6,14,0.8)') }}>
          <Card style={{ gap: 12 }}>
            <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '900' }}>Remove bad photo</Text>
            <Text style={styles.muted}>Remove this photo from the draft inspection? Capture a replacement if needed.</Text>
            <ActionButton label={busySlot === 'discarding' ? 'Removing…' : 'Remove photo'} tone="red" disabled={busySlot === 'discarding'} onPress={confirmDiscard} />
            <ActionButton label="Cancel" tone="black" disabled={busySlot === 'discarding'} onPress={() => setDiscardPending(null)} />
          </Card>
        </View>
      </Modal>
      <Modal visible={!!previewUrl} onRequestClose={() => setPreviewUrl(null)} animationType="fade">
        <View style={{ flex: 1, backgroundColor: palette.abyss, justifyContent: 'center', padding: 16 }}>
          <ActionButton label="Close Photo" tone="black" icon={X} onPress={() => setPreviewUrl(null)} />
          {previewUrl && <Image source={{ uri: previewUrl }} resizeMode="contain" style={{ flex: 1, width: '100%' }} />}
        </View>
      </Modal>
    </Screen>
  );
}
