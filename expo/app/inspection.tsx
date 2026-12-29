import { useLanguage } from '@/providers/language';
import { useAppearance } from '@/providers/appearance';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native';
import * as Location from 'expo-location';
import {
  Camera,
  CheckCircle2,
  Circle,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react-native';
import { Card, Pill, Screen, SectionTitle, getUiStyles } from '@/components/ui';
import { inspectionTrailer, inspectionTruck } from '@/data/mock';

import { LocalizedText as Text } from '@/components/LocalizedText';
import { useEcosystem } from '@/providers/ecosystem';
import { useAuth } from '@/providers/auth';
import {
  assessChecklistItem,
  confirmPhoto,
  createInspection,
  finalizeInspection,
  recordPhotoCapture,
  saveInspectionState,
  type DispatchManifest,
} from '@/services/equipmentValidation';
import {
  CATEGORY_CONFIGS,
  QUAD_CAPTURE_SLOTS,
  type ChecklistCategory,
  type ChecklistDef,
  type ChecklistItemDef,
  type GpsSnapshot,
  type InspectionState,
  type PhotoSlotId,
} from '@/types/checklist';

/**
 * Build the pre-trip checklist definition that feeds the production Equipment
 * Validation Engine. Item labels are reused from the existing inspection
 * checklist (data/mock.ts); each is assigned to one of the engine's three
 * validation categories (safety → blocks/OOS, security → blocks,
 * documentation → warns). No new validation logic is introduced here — this is
 * only the template the engine consumes via `createInspection`.
 */
const SECURITY_ITEMS = new Set(['Straps', 'Winch', 'Ramps']);
const DOCUMENTATION_ITEMS = ['Registration', 'Insurance', 'DOT Card', 'Bill of Lading'];

function buildCategoryItems(): Record<ChecklistCategory, ChecklistItemDef[]> {
  const safety: ChecklistItemDef[] = [];
  const security: ChecklistItemDef[] = [];
  const documentation: ChecklistItemDef[] = [];

  const push = (labels: string[], prefix: 'truck' | 'trailer') => {
    labels.forEach((label) => {
      const itemId = `${prefix}_${label.toLowerCase().replace(/\s+/g, '_')}`;
      if (SECURITY_ITEMS.has(label)) {
        security.push({ itemId, category: 'security', label: `${prefix === 'truck' ? 'Truck' : 'Trailer'} ${label}`, photoRequired: false });
      } else {
        safety.push({ itemId, category: 'safety', label: `${prefix === 'truck' ? 'Truck' : 'Trailer'} ${label}`, photoRequired: false });
      }
    });
  };

  push(inspectionTruck, 'truck');
  push(inspectionTrailer, 'trailer');

  DOCUMENTATION_ITEMS.forEach((label) => {
    documentation.push({
      itemId: `doc_${label.toLowerCase().replace(/\s+/g, '_')}`,
      category: 'documentation',
      label,
      photoRequired: false,
    });
  });

  return { safety, security, documentation };
}

function buildChecklistDef(): ChecklistDef {
  const grouped = buildCategoryItems();
  const category = (cat: ChecklistCategory) => ({
    label: CATEGORY_CONFIGS[cat].label,
    description: CATEGORY_CONFIGS[cat].description,
    blockingOnFail: CATEGORY_CONFIGS[cat].blockingOnFail,
    items: grouped[cat],
  });
  return {
    checklistId: 'preTrip_default_v1',
    checklistName: 'Start-of-Day Pre-Trip Inspection',
    applicableTo: { truckTypes: ['*'], trailerTypes: ['*'] },
    version: 1,
    effectiveFrom: '2024-01-01',
    categories: {
      safety: category('safety'),
      security: category('security'),
      documentation: category('documentation'),
    },
    quadCaptureSlots: QUAD_CAPTURE_SLOTS,
    speedRunThresholdSeconds: 180,
    gpsDistanceThresholdFeet: 50,
  };
}

const CHECKLIST_DEF = buildChecklistDef();

const CATEGORY_ORDER: ChecklistCategory[] = ['safety', 'security', 'documentation'];

/** Map a quad-capture slot to the evidence-pipeline checklist bucket. */
const SLOT_CHECKLIST: Record<PhotoSlotId, 'truck' | 'trailer'> = {
  photo_truck_plate: 'truck',
  photo_trailer_plate: 'trailer',
  photo_coupling: 'trailer',
  photo_cargo_seal: 'trailer',
};

async function readGps(): Promise<GpsSnapshot | null> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') {
      const req = await Location.requestForegroundPermissionsAsync();
      if (req.status !== 'granted') return null;
    }
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: loc.coords.latitude, lng: loc.coords.longitude, accuracy: loc.coords.accuracy ?? null };
  } catch {
    return null;
  }
}

export default function InspectionScreen() {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const { user } = useAuth();
  const {
    uploadInspectionEvidence,
    saveMaintenanceRecord,
    equipmentTruckProfile,
    equipmentTrailerProfile,
    activeShipment,
  } = useEcosystem();

  const inspectionDate = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Single source of truth: the engine's InspectionState.
  const [inspection, setInspection] = useState<InspectionState>(() =>
    createInspection({
      driverId: user?.uid ?? 'anon',
      sessionId: `sess_${inspectionDate}`,
      truckId: equipmentTruckProfile?.id ?? 'truck-unit',
      truckVin: equipmentTruckProfile?.id ?? 'truck-unit',
      truckPlate: equipmentTruckProfile?.id ?? 'truck-unit',
      trailerId: equipmentTrailerProfile?.id ?? 'trailer-unit',
      trailerVin: equipmentTrailerProfile?.id ?? 'trailer-unit',
      trailerPlate: equipmentTrailerProfile?.id ?? 'trailer-unit',
      checklistDef: CHECKLIST_DEF,
      inspectionDate,
    }),
  );

  const [busySlot, setBusySlot] = useState<PhotoSlotId | null>(null);
  const [finalizing, setFinalizing] = useState<boolean>(false);
  const [result, setResult] = useState<{ ok: boolean; reason: string } | null>(null);

  // Persist the engine's InspectionState to its existing local store so the
  // Dashboard departure card can read the current result without any new
  // collection or duplicate listener.
  useEffect(() => {
    saveInspectionState(inspection).catch(() => {});
  }, [inspection]);

  const items = inspection.checklist.items;

  const overall = useMemo(() => {
    if (inspection.status === 'complete' && inspection.departureUnlocked) {
      return { label: 'Cleared For Dispatch', color: statusColors.enRoute };
    }
    if (inspection.status === 'blocked' || inspection.oosEquipmentIds.length > 0) {
      return { label: 'Out Of Service', color: statusColors.emergency };
    }
    if (items.some((i) => i.status === 'fail')) {
      return { label: 'Needs Attention', color: statusColors.attention };
    }
    return { label: 'In Progress', color: palette.blue };
  }, [inspection.status, inspection.departureUnlocked, inspection.oosEquipmentIds.length, items]);

  const assessedCount = items.filter((i) => i.status !== 'unassessed').length;
  const photosConfirmed = QUAD_CAPTURE_SLOTS.filter(
    (s) => inspection.photos[s.slotId].status === 'confirmed',
  ).length;

  // Live Triple-Match preview against the active dispatch assignment.
  const dispatchManifest = useMemo<DispatchManifest | null>(() => {
    if (!activeShipment) return null;
    return {
      manifestId: activeShipment.id,
      driverId: (activeShipment as { driverId?: string }).driverId ?? user?.uid ?? '',
      truckVin: equipmentTruckProfile?.id ?? 'truck-unit',
      trailerId: equipmentTrailerProfile?.id ?? 'trailer-unit',
    };
  }, [activeShipment, user?.uid, equipmentTruckProfile?.id, equipmentTrailerProfile?.id]);

  const toggleItem = useCallback(
    async (itemId: string) => {
      const current = items.find((i) => i.itemId === itemId);
      if (!current) return;
      // Cycle: unassessed → pass → fail → pass
      const next: 'pass' | 'fail' = current.status === 'pass' ? 'fail' : 'pass';
      const gps = await readGps();
      const { state } = assessChecklistItem(inspection, itemId, next, null, gps);
      setInspection(state);
      setResult(null);
    },
    [inspection, items],
  );

  const captureSlot = useCallback(
    async (slotId: PhotoSlotId) => {
      if (!user) return;
      setBusySlot(slotId);
      try {
        const label = QUAD_CAPTURE_SLOTS.find((s) => s.slotId === slotId)?.label ?? slotId;
        const attachment = await uploadInspectionEvidence(
          inspection.inspectionId,
          SLOT_CHECKLIST[slotId],
          label,
          'Safe',
        );
        if (!attachment) return; // canceled
        const gps = await readGps();
        let next = recordPhotoCapture(inspection, slotId, attachment.url, attachment.sizeBytes ?? 0, gps);
        next = confirmPhoto(next, slotId);
        setInspection(next);
        setResult(null);
      } catch (e) {
        Alert.alert(t("Capture failed"), e instanceof Error ? e.message : t("Could not capture inspection photo."));
      } finally {
        setBusySlot(null);
      }
    },
    [user, inspection, uploadInspectionEvidence, t],
  );

  const complete = useCallback(async () => {
    setFinalizing(true);
    setResult(null);
    try {
      const gps = await readGps();
      const outcome = finalizeInspection(inspection, dispatchManifest, user?.uid ?? null, gps);
      setInspection(outcome.state);
      setResult(
        outcome.complete
          ? { ok: true, reason: 'Inspection complete. Driver cleared for dispatch.' }
          : { ok: false, reason: outcome.reason },
      );

      // Out-of-Service / critical safety failures generate the existing
      // maintenance workflow so Fleet + Equipment Intelligence pick it up.
      if (!outcome.complete && outcome.state.oosEquipmentIds.length > 0) {
        const failedSafety = outcome.state.checklist.items.filter(
          (i) => i.category === 'safety' && i.status === 'fail',
        );
        for (const item of failedSafety) {
          const isTruck = item.itemId.startsWith('truck_');
          try {
            await saveMaintenanceRecord({
              equipmentType: isTruck ? 'Truck' : 'Trailer',
              unit: isTruck
                ? equipmentTruckProfile?.id ?? 'Truck'
                : equipmentTrailerProfile?.id ?? 'Trailer',
              title: `OOS: ${item.label}`,
              due: new Date().toISOString().slice(0, 10),
              state: 'Out Of Service',
              priority: 'Critical',
              status: 'Out Of Service',
              notes: `Auto-generated from pre-trip inspection ${inspection.inspectionId}. Critical safety failure blocked departure.`,
            });
          } catch (e) {
            console.log('[inspection] OOS maintenance write failed', e);
          }
        }
      }
    } catch (e) {
      Alert.alert(t("Validation failed"), e instanceof Error ? e.message : t("Could not finalize inspection."));
    } finally {
      setFinalizing(false);
    }
  }, [inspection, dispatchManifest, user?.uid, saveMaintenanceRecord, equipmentTruckProfile?.id, equipmentTrailerProfile?.id, t]);

  const renderCategory = (cat: ChecklistCategory) => {
    const catItems = items.filter((i) => i.category === cat);
    if (catItems.length === 0) return null;
    const cfg = CATEGORY_CONFIGS[cat];
    return (
      <Card key={cat}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={{ fontSize: 17, fontWeight: '900', color: palette.ink }}>{cfg.label}</Text>
          <Pill label={cfg.blockingOnFail ? 'Blocks Departure' : 'Warning'} color={cfg.blockingOnFail ? palette.red : palette.yellow} />
        </View>
        <Text style={[styles.muted, { marginBottom: 8 }]}>{cfg.description}</Text>
        {catItems.map((item) => {
          const s = item.status;
          const color = s === 'pass' ? palette.green : s === 'fail' ? palette.red : s === 'out_of_service' ? palette.red : palette.line;
          const Icon = s === 'unassessed' ? Circle : s === 'fail' || s === 'out_of_service' ? XCircle : CheckCircle2;
          return (
            <Pressable
              key={item.itemId}
              onPress={() => toggleItem(item.itemId)}
              hitSlop={6}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 }}
            >
              <Icon color={color} size={22} />
              <Text style={{ flex: 1, fontWeight: '800', color: palette.ink }}>{item.label}</Text>
              <Text style={{ fontWeight: '900', fontSize: 12, color }}>
                {s === 'unassessed' ? 'TAP' : s === 'pass' ? 'PASS' : s === 'fail' ? 'FAIL' : 'OOS'}
              </Text>
            </Pressable>
          );
        })}
      </Card>
    );
  };

  const tm = inspection.verification.tripleMatch;
  const matchRow = (label: string, ok: boolean | null) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
      {ok === null ? (
        <Circle color={palette.muted} size={18} />
      ) : ok ? (
        <CheckCircle2 color={palette.green} size={18} />
      ) : (
        <XCircle color={palette.red} size={18} />
      )}
      <Text style={{ flex: 1, fontWeight: '800', color: palette.ink }}>{label}</Text>
      <Text style={{ fontWeight: '900', fontSize: 12, color: ok === null ? palette.muted : ok ? palette.green : palette.red }}>
        {ok === null ? 'PENDING' : ok ? 'MATCH' : 'MISMATCH'}
      </Text>
    </View>
  );

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, styles.centered]}>
        <SectionTitle title="Pre/Post Trip Inspection" action="Equipment Validation Engine" />

        <Card>
          <Pill label={overall.label} color={overall.color} />
          <Text style={{ fontSize: 22, fontWeight: '900', marginTop: 12, color: palette.ink }}>Current inspection status</Text>
          <Text style={styles.muted}>
            Assess every item, capture the four required photos, and complete to run Triple-Match, security, and Out-of-Service validation through the shared Equipment Validation Engine.
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <View style={{ flex: 1, backgroundColor: palette.glass, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: palette.hairline }}>
              <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '800' }}>Checklist</Text>
              <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '900', marginTop: 2 }}>{assessedCount}/{items.length}</Text>
            </View>
            <View style={{ flex: 1, backgroundColor: palette.glass, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: palette.hairline }}>
              <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '800' }}>Quad-Capture</Text>
              <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '900', marginTop: 2 }}>{photosConfirmed}/{QUAD_CAPTURE_SLOTS.length}</Text>
            </View>
          </View>
        </Card>

        {inspection.blockedReason ? (
          <Card style={{ borderColor: palette.red, borderWidth: 1 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <ShieldAlert color={palette.red} size={22} />
              <Text style={{ flex: 1, color: palette.red, fontWeight: '900' }}>{inspection.blockedReason}</Text>
            </View>
          </Card>
        ) : null}

        {CATEGORY_ORDER.map(renderCategory)}

        <Card>
          <Text style={{ fontSize: 17, fontWeight: '900', marginBottom: 4, color: palette.ink }}>Quad-Capture Evidence</Text>
          <Text style={[styles.muted, { marginBottom: 8 }]}>
            All four photos are required. Capture streams through the shared evidence pipeline into Fleet compliance.
          </Text>
          {QUAD_CAPTURE_SLOTS.map((slot) => {
            const state = inspection.photos[slot.slotId];
            const confirmed = state.status === 'confirmed';
            const busy = busySlot === slot.slotId;
            return (
              <Pressable
                key={slot.slotId}
                onPress={() => captureSlot(slot.slotId)}
                disabled={busy}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}
              >
                {confirmed ? <CheckCircle2 color={palette.green} size={22} /> : <Camera color={busy ? palette.muted : palette.cyan} size={22} />}
                <Text style={{ flex: 1, fontWeight: '800', color: palette.ink }}>{slot.label}</Text>
                <Text style={{ fontWeight: '900', fontSize: 12, color: confirmed ? palette.green : busy ? palette.muted : palette.cyan }}>
                  {confirmed ? 'CAPTURED' : busy ? 'SYNCING…' : 'CAPTURE'}
                </Text>
              </Pressable>
            );
          })}
        </Card>

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <ShieldCheck color={palette.cyan} size={20} />
            <Text style={{ fontSize: 17, fontWeight: '900', color: palette.ink }}>Triple-Match Verification</Text>
          </View>
          <Text style={[styles.muted, { marginBottom: 6 }]}>
            {dispatchManifest
              ? 'Validating driver, truck, and trailer against the active dispatch assignment.'
              : 'No active dispatch assignment found. Triple-Match runs at completion.'}
          </Text>
          {matchRow('Driver Assignment', dispatchManifest ? tm.driverMatch : null)}
          {matchRow('Truck Assignment', dispatchManifest ? tm.truckMatch : null)}
          {matchRow('Trailer Assignment', dispatchManifest ? tm.trailerMatch : null)}
        </Card>

        {result ? (
          <Card style={{ borderColor: result.ok ? palette.green : palette.red, borderWidth: 1 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              {result.ok ? <CheckCircle2 color={palette.green} size={22} /> : <ShieldAlert color={palette.red} size={22} />}
              <Text style={{ flex: 1, color: result.ok ? palette.green : palette.red, fontWeight: '900' }}>{result.reason}</Text>
            </View>
          </Card>
        ) : null}

        <Pressable
          onPress={complete}
          disabled={finalizing}
          style={{
            backgroundColor: finalizing ? palette.steelHi : palette.blue,
            borderRadius: 16,
            paddingVertical: 16,
            alignItems: 'center',
            flexDirection: 'row',
            justifyContent: 'center',
            gap: 10,
          }}
        >
          {finalizing ? <ActivityIndicator color={palette.white} /> : <ShieldCheck color={palette.white} size={20} />}
          <Text style={{ color: palette.white, fontWeight: '900', fontSize: 16 }}>
            {finalizing ? 'Running Validation…' : 'Complete Inspection'}
          </Text>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}
