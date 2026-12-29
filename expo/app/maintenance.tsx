import { useLanguage } from '@/providers/language';
import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, legacyColor, type Palette } from '@/constants/appearance';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cog,
  Disc,
  Droplets,
  FileText,
  Gauge,
  ImagePlus,
  Info,
  Settings2,
  ShieldCheck,
  Sparkles,
  Truck,
  Wrench,
} from 'lucide-react-native';
import { Card, MetricTile, Pill, ProgressBar, Screen, SectionTitle, StatusBadge, TrustRing, getUiStyles } from '@/components/ui';

import { LocalizedText as Text } from '@/components/LocalizedText';
import { useAuth } from '@/providers/auth';
import { useEcosystem } from '@/providers/ecosystem';
import type { TruckProfile, TrailerProfile } from '@/types/domain';
import type { LucideIcon } from 'lucide-react-native';

// ─── Display helpers — map actual Firestore field names to display strings ───
// The truck-profile form saves: truckMake, truckModel, truckYear, currentOdometer,
// fuelType, mpgEmpty, mpgLoaded, mpgTowing, truckType, rearWheelSetup, etc.
// The TypeScript types (TruckProfile/TrailerProfile) use: make, model, year, mileage, mpgEstimate.
// These helpers bridge the gap so existing saved data renders correctly.

function rawField(profile: TruckProfile | TrailerProfile | null, key: string): unknown {
  if (!profile) return undefined;
  return (profile as Record<string, unknown>)[key];
}

function strVal(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

function numVal(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const n = Number(value.trim());
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function formatEquipmentValue(value: unknown, suffix?: string): string {
  const s = strVal(value);
  if (s === undefined) return 'Not provided';
  return suffix ? `${s} ${suffix}` : s;
}

/** Resolve truck year from Firestore data (try truckYear first, then year). */
function getTruckYear(profile: TruckProfile | null): string {
  return strVal(rawField(profile, 'truckYear') ?? rawField(profile, 'year')) ?? 'Not provided';
}

/** Resolve truck make from Firestore data (try truckMake first, then make). */
function getTruckMake(profile: TruckProfile | null): string {
  return strVal(rawField(profile, 'truckMake') ?? rawField(profile, 'make')) ?? 'Not provided';
}

/** Resolve truck model from Firestore data (try truckModel first, then model). */
function getTruckModel(profile: TruckProfile | null): string {
  return strVal(rawField(profile, 'truckModel') ?? rawField(profile, 'model')) ?? 'Not provided';
}

/** Resolve truck full label (year + make + model) for display in cards and AI intelligence. */
function getTruckLabel(profile: TruckProfile | null): string {
  if (!profile) return 'No profile saved';
  const year = strVal(rawField(profile, 'truckYear') ?? rawField(profile, 'year'));
  const make = strVal(rawField(profile, 'truckMake') ?? rawField(profile, 'make'));
  const model = strVal(rawField(profile, 'truckModel') ?? rawField(profile, 'model'));
  if (!year && !make && !model) return 'No profile saved';
  return [year, make, model].filter(Boolean).join(' ') || 'No profile saved';
}

/** Resolve truck mileage from Firestore (currentOdometer first, then mileage). */
function getTruckMileage(profile: TruckProfile | null): number | undefined {
  return numVal(rawField(profile, 'currentOdometer') ?? rawField(profile, 'mileage'));
}

/** Resolve best available MPG from truck profile (prefers mpgEmpty, then mpgLoaded, then mpgTowing, then legacy mpgEstimate). */
function getTruckMpg(profile: TruckProfile | null): number | undefined {
  return numVal(rawField(profile, 'mpgEmpty'))
    ?? numVal(rawField(profile, 'mpgLoaded'))
    ?? numVal(rawField(profile, 'mpgTowing'))
    ?? numVal(rawField(profile, 'mpgEstimate'));
}

/** Resolve truck fuel type. */
function getTruckFuelType(profile: TruckProfile | null): string {
  return strVal(rawField(profile, 'fuelType')) ?? 'Not provided';
}

/** Resolve truck type (e.g. Sleeper, Day Cab). */
function getTruckType(profile: TruckProfile | null): string {
  return strVal(rawField(profile, 'truckType')) ?? 'Not provided';
}

/** Resolve rear wheel setup. */
function getTruckRearWheels(profile: TruckProfile | null): string {
  return strVal(rawField(profile, 'rearWheelSetup')) ?? 'Not provided';
}

// ─── Trailer helpers — handle both typed fields and raw Firestore keys ───

/** Resolve trailer type from Firestore (trailerType or legacy type). */
function getTrailerType(profile: TrailerProfile | null): string {
  return strVal(rawField(profile, 'trailerType') ?? rawField(profile, 'type')) ?? 'Not provided';
}

/** Resolve trailer GVWR. */
function getTrailerGvwr(profile: TrailerProfile | null): number | undefined {
  return numVal(rawField(profile, 'gvwr') ?? rawField(profile, 'gvwrLbs'));
}

/** Resolve trailer length in feet. */
function getTrailerLength(profile: TrailerProfile | null): number | undefined {
  return numVal(rawField(profile, 'trailerLengthFeet') ?? rawField(profile, 'lengthFeet') ?? rawField(profile, 'length'));
}

/** Resolve trailer capacity if available. */
function getTrailerCapacity(profile: TrailerProfile | null): number | undefined {
  return numVal(rawField(profile, 'capacity') ?? rawField(profile, 'capacityLbs'));
}

/** Resolve trailer label for display. */
function getTrailerLabel(profile: TrailerProfile | null): string {
  if (!profile) return 'No profile saved';
  const type = getTrailerType(profile);
  const length = getTrailerLength(profile);
  if (type === 'Not provided' && length === undefined) return 'No profile saved';
  const parts = [type !== 'Not provided' ? type : null, length !== undefined ? `${length}ft` : null].filter(Boolean);
  return parts.length > 0 ? parts.join(' • ') : 'No profile saved';
}

type State = 'Safe' | 'Needs Attention' | 'Out Of Service';

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  engine: Cog,
  tires: Disc,
  brakes: Settings2,
  fluids: Droplets,
  inspection: ShieldCheck,
  trailer: Truck,
  battery: Cog,
  transmission: Gauge,
  compliance: ShieldCheck,
  registration: Calendar,
  insurance: ShieldCheck,
  general: Wrench,
};

function inferCategory(title: string): string {
  const t = title.toLowerCase();
  if (t.includes('oil') || t.includes('fluid') || t.includes('coolant') || t.includes('fuel filter')) return 'fluids';
  if (t.includes('brake')) return 'brakes';
  if (t.includes('tire')) return 'tires';
  if (t.includes('transmission')) return 'transmission';
  if (t.includes('inspection') || t.includes('dot')) return 'inspection';
  if (t.includes('trailer') || t.includes('bearing')) return 'trailer';
  if (t.includes('registration') || t.includes('permit') || t.includes('renewal')) return 'registration';
  if (t.includes('insurance')) return 'insurance';
  if (t.includes('battery') || t.includes('electrical')) return 'battery';
  if (t.includes('engine')) return 'engine';
  if (t.includes('compliance')) return 'compliance';
  return 'general';
}

function stateColor(s: State, palette: Palette = appearanceTokens('tactical').palette): string {
  return s === 'Safe' ? palette.green : s === 'Out Of Service' ? palette.red : palette.yellow;
}

function stateTone(s: State): 'green' | 'yellow' | 'red' {
  return s === 'Safe' ? 'green' : s === 'Out Of Service' ? 'red' : 'yellow';
}

type EquipmentRow = {
  id: string;
  unit: string;
  title: string;
  due: string;
  state: State;
  category: string;
  icon: LucideIcon;
  equipmentType?: 'Truck' | 'Trailer' | 'Other';
  dueMileage?: number | null;
  priority?: 'Normal' | 'High' | 'Critical';
  estimatedCost?: number | null;
  notes?: string | null;
  status?: 'Upcoming' | 'Completed' | 'Overdue' | 'Needs Attention' | 'Out Of Service';
};

function matchesEquipmentType(row: EquipmentRow, type: 'Truck' | 'Trailer'): boolean {
  if (row.equipmentType) return row.equipmentType === type;
  return row.unit.toLowerCase().includes(type.toLowerCase());
}

type MaintenanceFormState = {
  equipmentType: 'Truck' | 'Trailer' | 'Other';
  unit: string;
  title: string;
  due: string;
  dueMileage: string;
  priority: 'Normal' | 'High' | 'Critical';
  estimatedCost: string;
  notes: string;
  status: 'Upcoming' | 'Completed' | 'Overdue' | 'Needs Attention' | 'Out Of Service';
};

const emptyMaintenanceForm: MaintenanceFormState = {
  equipmentType: 'Truck',
  unit: 'Truck',
  title: '',
  due: '',
  dueMileage: '',
  priority: 'Normal',
  estimatedCost: '',
  notes: '',
  status: 'Upcoming',
};

function stateFromForm(status: MaintenanceFormState['status'], priority: MaintenanceFormState['priority']): State {
  if (status === 'Out Of Service' || status === 'Overdue') return 'Out Of Service';
  if (status === 'Needs Attention' || priority === 'Critical' || priority === 'High') return 'Needs Attention';
  return 'Safe';
}

function parseOptionalNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

export default function MaintenanceScreen() {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const { user } = useAuth();
  const { maintenance, equipmentTruckProfile, equipmentTrailerProfile, driverDocuments, uploadMaintenanceEvidence, saveMaintenanceRecord, updateMaintenanceRecord } = useEcosystem();
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'urgent' | 'safe'>('all');
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [scheduleTarget, setScheduleTarget] = useState<'Truck' | 'Trailer' | null>(null);
  const [savingRecord, setSavingRecord] = useState<boolean>(false);
  const [form, setForm] = useState<MaintenanceFormState>(emptyMaintenanceForm);

  const truckProfile = equipmentTruckProfile;
  const trailerProfile = equipmentTrailerProfile;
  const truckRaw = truckProfile as Record<string, unknown> | null;
  const trailerRaw = trailerProfile as Record<string, unknown> | null;

  // ── Safe dev-only data audit log ──
  useEffect(() => {
    if (!__DEV__ || !user) return;
    const truckKeys = truckRaw ? Object.keys(truckRaw).filter((k) => k !== 'updatedAt') : [];
    const trailerKeys = trailerRaw ? Object.keys(trailerRaw).filter((k) => k !== 'updatedAt') : [];
    console.log('[equipment-intel] data audit', {
      driverUid: user.uid,
      truckLoaded: !!truckRaw,
      truckKeys,
      truckLabel: getTruckLabel(truckProfile),
      trailerLoaded: !!trailerRaw,
      trailerKeys,
      trailerLabel: getTrailerLabel(trailerProfile),
      maintenanceCount: maintenance.length,
      documentCount: driverDocuments.length,
    });
  }, [user, truckRaw, trailerRaw, truckProfile, trailerProfile, maintenance.length, driverDocuments.length]);

  // ── Derive equipment rows from maintenance records ──
  const rows = useMemo<EquipmentRow[]>(() => {
    const live: EquipmentRow[] = maintenance.map((m) => ({
      id: m.id,
      unit: m.unit,
      title: m.title,
      due: m.due,
      state: m.state,
      category: inferCategory(m.title),
      icon: CATEGORY_ICONS[inferCategory(m.title)] ?? Wrench,
      equipmentType: m.equipmentType,
      dueMileage: m.dueMileage,
      priority: m.priority,
      estimatedCost: m.estimatedCost,
      notes: m.notes,
      status: m.status,
    }));
    const seen = new Set<string>();
    return live.filter((r) => {
      const key = `${r.unit}::${r.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [maintenance]);

  // ── Truck vs Trailer splits ──
  const truckRows = useMemo(() => rows.filter((r) => r.unit.toLowerCase().includes('truck')), [rows]);
  const trailerRows = useMemo(() => rows.filter((r) => r.unit.toLowerCase().includes('trailer')), [rows]);

  const truckReadiness = useMemo(() => {
    const total = Math.max(1, truckRows.length);
    const safe = truckRows.filter((r) => r.state === 'Safe').length;
    const attention = truckRows.filter((r) => r.state === 'Needs Attention').length;
    const oos = truckRows.filter((r) => r.state === 'Out Of Service').length;
    return Math.max(0, Math.min(100, Math.round(((safe + attention * 0.55) / total) * 100) - (oos > 0 ? 18 : 0)));
  }, [truckRows]);

  const trailerReadiness = useMemo(() => {
    const total = Math.max(1, trailerRows.length);
    const safe = trailerRows.filter((r) => r.state === 'Safe').length;
    const attention = trailerRows.filter((r) => r.state === 'Needs Attention').length;
    const oos = trailerRows.filter((r) => r.state === 'Out Of Service').length;
    return Math.max(0, Math.min(100, Math.round(((safe + attention * 0.55) / total) * 100) - (oos > 0 ? 18 : 0)));
  }, [trailerRows]);

  const counts = useMemo(() => {
    let safe = 0, attention = 0, oos = 0;
    rows.forEach((r) => {
      if (r.state === 'Safe') safe++;
      else if (r.state === 'Needs Attention') attention++;
      else oos++;
    });
    return { safe, attention, oos };
  }, [rows]);

  // ── Overall operational readiness score ──
  const readiness = useMemo(() => {
    const total = Math.max(1, rows.length);
    const raw = (counts.safe + counts.attention * 0.55) / total;
    const penalty = counts.oos > 0 ? 18 : 0;
    return Math.max(0, Math.min(100, Math.round(raw * 100) - penalty));
  }, [rows, counts]);

  // ── Next required service: earliest Needs Attention item ──
  const nextService = useMemo(() => {
    const urgent = rows.filter((r) => r.state === 'Needs Attention' || r.state === 'Out Of Service');
    if (urgent.length === 0) return rows.find((r) => r.state === 'Safe') ?? null;
    urgent.sort((a, b) => a.due.localeCompare(b.due));
    return urgent[0];
  }, [rows]);

  // ── Upcoming events (sorted by urgency then due date) ──
  const upcomingEvents = useMemo(() => {
    const sorted = [...rows].sort((a, b) => {
      const severity = { 'Out Of Service': 0, 'Needs Attention': 1, 'Safe': 2 } as const;
      const sa = severity[a.state];
      const sb = severity[b.state];
      if (sa !== sb) return sa - sb;
      return a.due.localeCompare(b.due);
    });
    return sorted;
  }, [rows]);

  const equipmentScheduleRows = useMemo(
    () => scheduleTarget ? rows.filter(row => matchesEquipmentType(row, scheduleTarget)) : [],
    [rows, scheduleTarget],
  );

  const filtered = useMemo(() => {
    if (filter === 'urgent') return rows.filter((r) => r.state !== 'Safe');
    if (filter === 'safe') return rows.filter((r) => r.state === 'Safe');
    return rows;
  }, [rows, filter]);

  const openCreateMaintenanceRecord = useCallback(() => {
    setEditingRecordId(null);
    const initialType: MaintenanceFormState['equipmentType'] = truckProfile ? 'Truck' : trailerProfile ? 'Trailer' : 'Truck';
    const initialUnit = initialType === 'Trailer' ? getTrailerLabel(trailerProfile) : initialType === 'Truck' ? getTruckLabel(truckProfile) : 'Other Equipment';
    setForm({ ...emptyMaintenanceForm, equipmentType: initialType, unit: initialUnit === 'No profile saved' ? initialType : initialUnit });
    setCreateOpen(true);
  }, [truckProfile, trailerProfile]);

  const openEditMaintenanceRecord = useCallback((row: EquipmentRow) => {
    const equipmentType = row.equipmentType ?? (row.unit.toLowerCase().includes('trailer') ? 'Trailer' : 'Truck');
    setScheduleTarget(null);
    setEditingRecordId(row.id);
    setForm({
      equipmentType,
      unit: row.unit,
      title: row.title,
      due: row.due,
      dueMileage: row.dueMileage == null ? '' : String(row.dueMileage),
      priority: row.priority ?? (row.state === 'Out Of Service' ? 'Critical' : row.state === 'Needs Attention' ? 'High' : 'Normal'),
      estimatedCost: row.estimatedCost == null ? '' : String(row.estimatedCost),
      notes: row.notes ?? '',
      status: row.status ?? (row.state === 'Safe' ? 'Upcoming' : row.state),
    });
    setCreateOpen(true);
  }, []);

  const openSchedulesForEquipment = useCallback((equipmentType: 'Truck' | 'Trailer') => {
    setScheduleTarget(equipmentType);
  }, []);

  const updateEquipmentType = useCallback((equipmentType: MaintenanceFormState['equipmentType']) => {
    const unit = equipmentType === 'Truck'
      ? getTruckLabel(truckProfile)
      : equipmentType === 'Trailer'
        ? getTrailerLabel(trailerProfile)
        : 'Other Equipment';
    setForm((prev) => ({ ...prev, equipmentType, unit: unit === 'No profile saved' ? equipmentType : unit }));
  }, [truckProfile, trailerProfile]);

  const createMaintenanceRecord = useCallback(async () => {
    const title = form.title.trim();
    const due = form.due.trim();
    const unit = form.unit.trim();
    if (!title || !due || !unit) {
      Alert.alert(t("Missing details"), t("Add the equipment assigned, service type, and due date before saving."));
      return;
    }
    setSavingRecord(true);
    try {
      const input = {
        equipmentType: form.equipmentType,
        unit,
        title,
        due,
        dueMileage: parseOptionalNumber(form.dueMileage),
        priority: form.priority,
        estimatedCost: parseOptionalNumber(form.estimatedCost),
        notes: form.notes.trim() || null,
        status: form.status,
        state: stateFromForm(form.status, form.priority),
      };
      if (editingRecordId) await updateMaintenanceRecord(editingRecordId, input);
      else await saveMaintenanceRecord(input);
      setCreateOpen(false);
      setEditingRecordId(null);
      setForm(emptyMaintenanceForm);
    } catch (e) {
      Alert.alert(t("Record not saved"), e instanceof Error ? e.message : t("Could not save the maintenance record."));
    } finally {
      setSavingRecord(false);
    }
  }, [form, editingRecordId, saveMaintenanceRecord, updateMaintenanceRecord, t]);

  // ── Upload evidence (preserved from original) ──
  const attach = useCallback(
    async (row: EquipmentRow) => {
      setBusy(row.id);
      try {
        await uploadMaintenanceEvidence(row.id, row.unit, row.title, row.state);
      } catch (e) {
        Alert.alert(t("Upload failed"), e instanceof Error ? e.message : t("Could not sync maintenance evidence."));
      } finally {
        setBusy(null);
      }
    },
    [uploadMaintenanceEvidence, t],
  );

  const hasEquipmentProfiles = !!truckProfile || !!trailerProfile;

  // ── Derive AI intelligence guidance (UI only, data-driven) ──
  const intelligence = useMemo(() => {
    const lines: { text: string; tone: 'green' | 'yellow' | 'red' | 'cyan' }[] = [];

    if (rows.length === 0 && hasEquipmentProfiles) {
      // Equipment profiles exist but no maintenance records yet — onboarding guidance
      lines.push({ text: 'Equipment profiles detected — no maintenance records yet.', tone: 'cyan' });
      if (truckProfile) lines.push({ text: `Truck: ${getTruckLabel(truckProfile)} — ready for service tracking.`, tone: 'green' });
      if (trailerProfile) lines.push({ text: `Trailer: ${getTrailerLabel(trailerProfile)} — ready for service tracking.`, tone: 'green' });
      lines.push({ text: 'Create your first maintenance record to unlock equipment intelligence.', tone: 'cyan' });
      return lines;
    }

    if (rows.length === 0) return null;

    if (counts.oos > 0) {
      lines.push({ text: `${counts.oos} equipment item${counts.oos > 1 ? 's' : ''} require${counts.oos === 1 ? 's' : ''} immediate attention.`, tone: 'red' });
    }
    if (counts.attention > 0) {
      lines.push({ text: `${counts.attention} item${counts.attention > 1 ? 's' : ''} require${counts.attention === 1 ? 's' : ''} service soon.`, tone: 'yellow' });
    }

    if (nextService) {
      lines.push({ text: `Next service: ${nextService.title} on ${nextService.unit} — due ${nextService.due}.`, tone: 'cyan' });
    }

    const truckMileage = getTruckMileage(truckProfile);
    const truckMpg = getTruckMpg(truckProfile);
    if (truckMileage !== undefined) {
      const milesToService = truckMileage % 15000;
      const nextMiles = 15000 - milesToService;
      if (nextMiles > 0 && nextMiles < 5000) {
        lines.push({ text: `Next routine service due in approximately ${nextMiles.toLocaleString()} miles.`, tone: 'yellow' });
      } else if (nextMiles >= 5000) {
        lines.push({ text: `Next routine service due in approximately ${nextMiles.toLocaleString()} miles.`, tone: 'cyan' });
      }
    }

    if (truckMpg !== undefined) {
      lines.push({ text: `Current MPG baseline: ${truckMpg} MPG.`, tone: 'green' });
    }

    if (counts.oos === 0 && counts.attention === 0 && counts.safe > 0) {
      lines.push({ text: 'No critical maintenance currently detected.', tone: 'green' });
    }

    return lines.length > 0 ? lines : [{ text: 'Begin tracking maintenance to unlock equipment intelligence.', tone: 'cyan' }];
  }, [rows, counts, nextService, truckProfile, hasEquipmentProfiles]);

  // ── Has any maintenance records at all? ──
  const hasRecords = rows.length > 0;

  // ── Document readiness derived from driver documents ──
  const documentReadiness = useMemo(() => {
    if (driverDocuments.length === 0) return { active: 0, expiring: 0, expired: 0, total: 0 };
    let active = 0, expiring = 0, expired = 0;
    const now = Date.now();
    driverDocuments.forEach((d) => {
      if (!d.expiresAtIso) { active++; return; }
      const exp = new Date(d.expiresAtIso).getTime();
      if (Number.isNaN(exp)) { active++; return; }
      if (exp < now) expired++;
      else if (exp - now < 30 * 24 * 60 * 60 * 1000) expiring++;
      else active++;
    });
    return { active, expiring, expired, total: driverDocuments.length };
  }, [driverDocuments]);

  // ── Compliance readiness: equipment profiles + documents = compliant baseline ──
  const complianceReadiness = useMemo(() => {
    const hasTruck = !!truckProfile;
    const hasTrailer = !!trailerProfile;
    const hasDocs = driverDocuments.length > 0;
    const score = (hasTruck ? 35 : 0) + (hasTrailer ? 35 : 0) + (hasDocs ? 30 : 0);
    return { score, hasTruck, hasTrailer, hasDocs };
  }, [truckProfile, trailerProfile, driverDocuments]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, styles.centered]}>
        {/* ─── Equipment Intelligence Header ─── */}
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Sparkles color={palette.cyan} size={14} />
            <Text style={{ color: palette.cyan, fontSize: 11, fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase' }}>
              Equipment Intelligence Center
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 12 }}>
            <TrustRing score={readiness} size={104} label="Readiness" />
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.chrome, fontSize: 22, fontWeight: '900', letterSpacing: -0.4 }}>
                {readiness >= 90 ? 'Fleet Ready' : readiness >= 70 ? 'Operational' : readiness >= 50 ? 'Service Soon' : 'Action Required'}
              </Text>
              <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 4 }}>
                Equipment health, compliance, and operational readiness synced with Fleet.
              </Text>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                <Pill label={`${counts.safe} healthy`} color={palette.green} />
                <Pill label={`${counts.attention} watch`} color={palette.yellow} />
                {counts.oos > 0 ? <Pill label={`${counts.oos} urgent`} color={palette.red} /> : null}
              </View>
            </View>
          </View>
          <View style={{ marginTop: 16 }}>
            <ProgressBar
              progress={readiness / 100}
              tone={readiness >= 80 ? 'green' : readiness >= 60 ? 'cyan' : 'yellow'}
              label="Operational Readiness"
              hint={`${readiness}%`}
            />
          </View>

          {/* Truck / Trailer readiness sub-bars */}
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
            <View style={{ flex: 1 }}>
              <ProgressBar
                progress={truckReadiness / 100}
                tone={truckReadiness >= 80 ? 'green' : truckReadiness >= 60 ? 'cyan' : 'yellow'}
                height={5}
                label="Truck"
                hint={`${truckReadiness}%`}
              />
            </View>
            <View style={{ flex: 1 }}>
              <ProgressBar
                progress={trailerReadiness / 100}
                tone={trailerReadiness >= 80 ? 'green' : trailerReadiness >= 60 ? 'cyan' : 'yellow'}
                height={5}
                label="Trailer"
                hint={`${trailerReadiness}%`}
              />
            </View>
          </View>

          {/* Next required service callout */}
          {nextService ? (
            <View
              style={{
                marginTop: 14,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 14,
                backgroundColor: nextService.state === 'Out Of Service' ? legacyColor(appearanceMode, 'rgba(229,57,53,0.12)') : legacyColor(appearanceMode, 'rgba(34,211,238,0.09)'),
                borderWidth: 1,
                borderColor: nextService.state === 'Out Of Service' ? legacyColor(appearanceMode, 'rgba(229,57,53,0.3)') : legacyColor(appearanceMode, 'rgba(34,211,238,0.25)'),
              }}
            >
              <Clock color={nextService.state === 'Out Of Service' ? palette.red : palette.cyan} size={16} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' }}>
                  Next Required Service
                </Text>
                <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '900', marginTop: 2 }}>
                  {nextService.title} • {nextService.unit} • Due {nextService.due}
                </Text>
              </View>
              <Pill label={nextService.state} color={stateColor(nextService.state, palette)} />
            </View>
          ) : null}
        </Card>

        {/* ─── Equipment Summary Cards ─── */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {/* Truck Card */}
          <View style={{ flex: 1 }}>
            <Pressable onPress={() => openSchedulesForEquipment('Truck')} accessibilityRole="button">
            <Card style={{ minHeight: 140 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: legacyColor(appearanceMode, 'rgba(18,104,243,0.16)'), borderWidth: 1, borderColor: legacyColor(appearanceMode, 'rgba(18,104,243,0.35)') }}>
                  <Truck color={palette.blue} size={18} />
                </View>
                <View>
                  <Text style={{ color: palette.chrome, fontSize: 14, fontWeight: '900' }}>Truck</Text>
                  <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700' }}>
                    {getTruckLabel(truckProfile)}
                  </Text>
                </View>
              </View>
              {truckProfile ? (
                <View style={{ marginTop: 12, gap: 6 }}>
                  {(() => {
                    const mi = getTruckMileage(truckProfile);
                    return mi !== undefined ? (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Mileage</Text>
                        <Text style={{ color: palette.chrome, fontSize: 11, fontWeight: '900' }}>{mi.toLocaleString()} mi</Text>
                      </View>
                    ) : (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Mileage</Text>
                        <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700' }}>Not provided</Text>
                      </View>
                    );
                  })()}
                  {(() => {
                    const mpg = getTruckMpg(truckProfile);
                    return mpg !== undefined ? (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Avg MPG</Text>
                        <Text style={{ color: palette.green, fontSize: 11, fontWeight: '900' }}>{mpg} MPG</Text>
                      </View>
                    ) : (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Avg MPG</Text>
                        <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700' }}>Not provided</Text>
                      </View>
                    );
                  })()}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Fuel</Text>
                    <Text style={{ color: palette.chrome, fontSize: 11, fontWeight: '900' }}>{getTruckFuelType(truckProfile)}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Status</Text>
                    <StatusBadge
                      label={truckReadiness >= 80 ? 'Healthy' : truckReadiness >= 60 ? 'Watch' : 'Service'}
                      tone={truckReadiness >= 80 ? 'green' : truckReadiness >= 60 ? 'yellow' : 'red'}
                      compact
                    />
                  </View>
                </View>
              ) : (
                <View style={{ marginTop: 10 }}>
                  <Text style={[styles.muted, { fontSize: 11 }]}>
                    Add your truck profile to unlock mileage tracking, fuel analytics, and service predictions.
                  </Text>
                </View>
              )}
              <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '800', marginTop: 8 }}>Tap to manage schedules</Text>
            </Card>
            </Pressable>
          </View>

          {/* Trailer Card */}
          <View style={{ flex: 1 }}>
            <Pressable onPress={() => openSchedulesForEquipment('Trailer')} accessibilityRole="button">
            <Card style={{ minHeight: 140 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.14)'), borderWidth: 1, borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.3)') }}>
                  <Truck color={palette.cyan} size={18} />
                </View>
                <View>
                  <Text style={{ color: palette.chrome, fontSize: 14, fontWeight: '900' }}>Trailer</Text>
                  <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700' }}>
                    {getTrailerLabel(trailerProfile)}
                  </Text>
                </View>
              </View>
              {trailerProfile ? (
                <View style={{ marginTop: 12, gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Type</Text>
                    <Text style={{ color: palette.chrome, fontSize: 11, fontWeight: '900' }}>{getTrailerType(trailerProfile)}</Text>
                  </View>
                  {(() => {
                    const g = getTrailerGvwr(trailerProfile);
                    return g !== undefined ? (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>GVWR</Text>
                        <Text style={{ color: palette.chrome, fontSize: 11, fontWeight: '900' }}>{g.toLocaleString()} lbs</Text>
                      </View>
                    ) : null;
                  })()}
                  {(() => {
                    const len = getTrailerLength(trailerProfile);
                    return len !== undefined ? (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Length</Text>
                        <Text style={{ color: palette.chrome, fontSize: 11, fontWeight: '900' }}>{len} ft</Text>
                      </View>
                    ) : null;
                  })()}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Status</Text>
                    <StatusBadge
                      label={trailerReadiness >= 80 ? 'Healthy' : trailerReadiness >= 60 ? 'Watch' : 'Service'}
                      tone={trailerReadiness >= 80 ? 'green' : trailerReadiness >= 60 ? 'yellow' : 'red'}
                      compact
                    />
                  </View>
                </View>
              ) : (
                <View style={{ marginTop: 10 }}>
                  <Text style={[styles.muted, { fontSize: 11 }]}>
                    Add your trailer profile to enable equipment tracking and compliance monitoring.
                  </Text>
                </View>
              )}
              <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '800', marginTop: 8 }}>Tap to manage schedules</Text>
            </Card>
            </Pressable>
          </View>
        </View>

        {/* ─── Document & Compliance Readiness (shown when profiles exist, even without maintenance) ─── */}
        {hasEquipmentProfiles && !hasRecords ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {/* Document Readiness Card */}
            <View style={{ flex: 1 }}>
              <Card style={{ minHeight: 120 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: legacyColor(appearanceMode, 'rgba(250,204,21,0.14)'), borderWidth: 1, borderColor: legacyColor(appearanceMode, 'rgba(250,204,21,0.3)') }}>
                    <FileText color={palette.yellow} size={16} />
                  </View>
                  <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '900' }}>Document Readiness</Text>
                </View>
                {driverDocuments.length > 0 ? (
                  <View style={{ marginTop: 10, gap: 5 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Active documents</Text>
                      <Text style={{ color: palette.green, fontSize: 11, fontWeight: '900' }}>{documentReadiness.active}</Text>
                    </View>
                    {documentReadiness.expiring > 0 ? (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Expiring soon</Text>
                        <Text style={{ color: palette.yellow, fontSize: 11, fontWeight: '900' }}>{documentReadiness.expiring}</Text>
                      </View>
                    ) : null}
                    {documentReadiness.expired > 0 ? (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Expired</Text>
                        <Text style={{ color: palette.red, fontSize: 11, fontWeight: '900' }}>{documentReadiness.expired}</Text>
                      </View>
                    ) : null}
                  </View>
                ) : (
                  <View style={{ marginTop: 10 }}>
                    <Text style={[styles.muted, { fontSize: 11 }]}>
                      Upload your CDL, insurance, permits, and registration to begin tracking compliance.
                    </Text>
                  </View>
                )}
              </Card>
            </View>

            {/* Compliance Readiness Card */}
            <View style={{ flex: 1 }}>
              <Card style={{ minHeight: 120 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.14)'), borderWidth: 1, borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.3)') }}>
                    <ClipboardCheck color={palette.cyan} size={16} />
                  </View>
                  <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '900' }}>Compliance</Text>
                </View>
                <View style={{ marginTop: 10, gap: 5 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Truck profile</Text>
                    <StatusBadge label={complianceReadiness.hasTruck ? 'Saved' : 'Missing'} tone={complianceReadiness.hasTruck ? 'green' : 'yellow'} compact />
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Trailer profile</Text>
                    <StatusBadge label={complianceReadiness.hasTrailer ? 'Saved' : 'Missing'} tone={complianceReadiness.hasTrailer ? 'green' : 'yellow'} compact />
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>Documents</Text>
                    <StatusBadge label={complianceReadiness.hasDocs ? 'On File' : 'Missing'} tone={complianceReadiness.hasDocs ? 'green' : 'yellow'} compact />
                  </View>
                </View>
              </Card>
            </View>
          </View>
        ) : null}

        {/* ─── Filter chips ─── */}
        {hasRecords ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['all', 'urgent', 'safe'] as const).map((k) => (
              <Pressable
                key={k}
                onPress={() => setFilter(k)}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: filter === k ? palette.cyan : palette.hairline,
                  backgroundColor: filter === k ? legacyColor(appearanceMode, 'rgba(34,211,238,0.14)') : legacyColor(appearanceMode, 'rgba(8,16,32,0.4)'),
                }}
              >
                <Text
                  style={{
                    color: filter === k ? palette.cyan : palette.chromeMuted,
                    fontSize: 11,
                    fontWeight: '900',
                    letterSpacing: 1,
                    textTransform: 'uppercase',
                  }}
                >
                  {k === 'all' ? `All • ${rows.length}` : k === 'urgent' ? `Urgent • ${counts.attention + counts.oos}` : `Healthy • ${counts.safe}`}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* ─── Upcoming Equipment Events (Operational Timeline) ─── */}
        <SectionTitle title="Upcoming Equipment Events" action={hasRecords ? 'Fleet synced' : undefined} />
        {!hasRecords ? (
          /* ── Premium Empty State ── */
          <Card>
            <View style={{ alignItems: 'center', paddingVertical: 12, gap: 12 }}>
              <View
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 32,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.10)'),
                  borderWidth: 1,
                  borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.25)'),
                }}
              >
                <Wrench color={palette.cyan} size={28} />
              </View>
              <View style={{ alignItems: 'center', gap: 6 }}>
                <Text style={{ color: palette.chrome, fontSize: 18, fontWeight: '900', textAlign: 'center' }}>
                  Your equipment is ready to begin building its maintenance history.
                </Text>
                <Text style={[styles.muted, { textAlign: 'center', maxWidth: 300 }]}>
                  Track services, inspections, repairs, compliance, and operational readiness from one place.
                </Text>
              </View>
              <Pressable
                onPress={openCreateMaintenanceRecord}
                accessibilityRole="button"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 14,
                  backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.12)'),
                  borderWidth: 1,
                  borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.3)'),
                }}
              >
                <Info color={palette.cyan} size={14} />
                <Text style={{ color: palette.cyan, fontSize: 12, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' }}>
                  Create First Maintenance Record
                </Text>
              </Pressable>
            </View>
          </Card>
        ) : filtered.length === 0 ? (
          <Card>
            <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 16 }}>No matching records in this view.</Text>
            <Text style={styles.muted}>Try switching to a different filter to see more equipment events.</Text>
          </Card>
        ) : (
          /* ── Event list ── */
          filtered.map((row) => {
            const c = stateColor(row.state, palette);
            const tone = stateTone(row.state);
            const Icon = row.icon;

            // Priority derived from state
            const priorityLabel = row.state === 'Out Of Service' ? 'Critical' : row.state === 'Needs Attention' ? 'High' : 'Normal';
            const priorityTone = row.state === 'Out Of Service' ? 'red' as const : row.state === 'Needs Attention' ? 'yellow' as const : 'green' as const;

            return (
              <Card key={row.id}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
                  <View
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 14,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: `${c}1A`,
                      borderWidth: 1,
                      borderColor: `${c}55`,
                    }}
                  >
                    <Icon color={c} size={20} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ fontWeight: '900', fontSize: 16, color: palette.chrome, flex: 1 }} numberOfLines={1}>{row.title}</Text>
                      <Pill label={row.state} color={c} />
                    </View>
                    <Text style={styles.muted}>{row.unit}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Calendar color={palette.chromeMuted} size={11} />
                        <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700' }}>Due {row.due}</Text>
                      </View>
                      {row.dueMileage !== undefined && row.dueMileage !== null ? (
                        <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700' }}>• {row.dueMileage.toLocaleString()} mi</Text>
                      ) : null}
                      {row.estimatedCost !== undefined && row.estimatedCost !== null ? (
                        <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700' }}>• ${row.estimatedCost.toLocaleString()}</Text>
                      ) : null}
                      <StatusBadge label={row.priority ?? priorityLabel} tone={priorityTone} compact />
                    </View>
                  </View>
                </View>
                <Pressable onPress={() => openEditMaintenanceRecord(row)} accessibilityRole="button"
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 12 }}>
                  <Settings2 color={palette.cyan} size={15} />
                  <Text style={{ color: palette.cyan, fontSize: 11, fontWeight: '900', textTransform: 'uppercase' }}>Edit schedule</Text>
                </Pressable>
                <View style={{ marginTop: 12 }}>
                  <ProgressBar
                    progress={row.state === 'Safe' ? 0.85 : row.state === 'Needs Attention' ? 0.45 : 0.12}
                    tone={tone}
                    height={6}
                  />
                </View>
                <Pressable
                  onPress={() => attach(row)}
                  style={{
                    flexDirection: 'row',
                    gap: 8,
                    alignItems: 'center',
                    marginTop: 12,
                    paddingTop: 12,
                    borderTopWidth: 1,
                    borderTopColor: palette.hairline,
                  }}
                >
                  <ImagePlus color={busy === row.id ? palette.chromeMuted : palette.cyan} size={18} />
                  <Text
                    style={{
                      color: busy === row.id ? palette.chromeMuted : palette.cyan,
                      fontWeight: '900',
                      fontSize: 12,
                      letterSpacing: 0.6,
                      textTransform: 'uppercase',
                    }}
                  >
                    {busy === row.id ? 'Uploading evidence…' : 'Attach service evidence'}
                  </Text>
                </Pressable>
              </Card>
            );
          })
        )}

        {/* ─── Equipment Health Indicators ─── */}
        {hasRecords ? (
          <Card>
            <Text style={{ color: palette.chrome, fontSize: 14, fontWeight: '900', marginBottom: 12 }}>
              Equipment Health Indicators
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <StatusBadge label={`${counts.safe} Healthy`} tone="green" icon={CheckCircle2} />
              <StatusBadge label={`${counts.attention} Attention`} tone="yellow" icon={AlertTriangle} />
              {counts.oos > 0 ? <StatusBadge label={`${counts.oos} Overdue`} tone="red" icon={AlertTriangle} /> : null}
              <StatusBadge label={`${rows.length} Total`} tone="cyan" icon={Info} />
            </View>
          </Card>
        ) : null}

        {/* ─── VelozOS AI Equipment Intelligence ─── */}
        {intelligence ? (
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <Sparkles color={palette.cyan} size={14} />
              <Text style={{ color: palette.cyan, fontSize: 11, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' }}>
                VelozOS Equipment Intelligence
              </Text>
            </View>
            <View style={{ gap: 8 }}>
              {intelligence.map((line, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                  <View
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: (palette as Record<string, string>)[line.tone] ?? palette.cyan,
                      marginTop: 5,
                    }}
                  />
                  <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '700', flex: 1, lineHeight: 18 }}>
                    {line.text}
                  </Text>
                </View>
              ))}
            </View>
            {!hasRecords ? (
              <Pressable
                onPress={openCreateMaintenanceRecord}
                accessibilityRole="button"
                style={{
                  marginTop: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  paddingVertical: 10,
                  borderRadius: 14,
                  backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.12)'),
                  borderWidth: 1,
                  borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.3)'),
                }}
              >
                <Wrench color={palette.cyan} size={14} />
                <Text style={{ color: palette.cyan, fontSize: 12, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' }}>
                  Create First Maintenance Record
                </Text>
              </Pressable>
            ) : null}
            <View
              style={{
                marginTop: 12,
                paddingTop: 10,
                borderTopWidth: 1,
                borderTopColor: palette.hairline,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Info color={palette.chromeMuted} size={11} />
              <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '700' }}>
                Intelligence derived from your equipment records. Guidance only — not a replacement for professional inspection.
              </Text>
            </View>
          </Card>
        ) : null}
      </ScrollView>

      <Modal visible={scheduleTarget !== null} transparent animationType="slide" onRequestClose={() => setScheduleTarget(null)}>
        <View style={{ flex: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(0,0,0,0.58)'), justifyContent: 'flex-end' }}>
          <View style={{ maxHeight: '78%', backgroundColor: palette.abyss, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: palette.hairline }}>
            <ScrollView contentContainerStyle={{ padding: 18, gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ color: palette.chrome, fontSize: 20, fontWeight: '900' }}>{scheduleTarget} Maintenance Schedules</Text>
                <Pressable onPress={() => setScheduleTarget(null)} style={{ padding: 8 }}><Text style={{ color: palette.chromeMuted, fontSize: 13, fontWeight: '900' }}>Close</Text></Pressable>
              </View>
              {equipmentScheduleRows.length === 0 ? (
                <Card><Text style={{ color: palette.chrome, fontWeight: '900' }}>No {scheduleTarget?.toLowerCase()} schedules yet.</Text><Text style={styles.muted}>Add a schedule now. You can return here anytime to update it.</Text></Card>
              ) : equipmentScheduleRows.map(row => (
                <Card key={row.id}>
                  <Text style={{ color: palette.chrome, fontSize: 15, fontWeight: '900' }}>{row.title}</Text>
                  <Text style={styles.muted}>{row.unit} · Due {row.due}{row.dueMileage != null ? ` · ${row.dueMileage.toLocaleString()} mi` : ''}</Text>
                  <Pressable onPress={() => openEditMaintenanceRecord(row)} style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10 }}>
                    <Settings2 color={palette.cyan} size={15} /><Text style={{ color: palette.cyan, fontWeight: '900' }}>Edit schedule</Text>
                  </Pressable>
                </Card>
              ))}
              <Pressable onPress={() => {
                if (!scheduleTarget) return;
                const type = scheduleTarget;
                const label = type === 'Truck' ? getTruckLabel(truckProfile) : getTrailerLabel(trailerProfile);
                setEditingRecordId(null);
                setForm({ ...emptyMaintenanceForm, equipmentType: type, unit: label === 'No profile saved' ? type : label });
                setScheduleTarget(null);
                setCreateOpen(true);
              }} style={{ alignItems: 'center', paddingVertical: 14, borderRadius: 16, backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.16)'), borderWidth: 1, borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.36)') }}>
                <Text style={{ color: palette.cyan, fontSize: 13, fontWeight: '900', textTransform: 'uppercase' }}>Add Maintenance Schedule</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={createOpen} transparent animationType="slide" onRequestClose={() => { setCreateOpen(false); setEditingRecordId(null); }}>
        <View style={{ flex: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(0,0,0,0.58)'), justifyContent: 'flex-end' }}>
          <View style={{ maxHeight: '88%', backgroundColor: palette.abyss, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: palette.hairline }}>
            <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View>
                  <Text style={{ color: palette.chrome, fontSize: 20, fontWeight: '900' }}>{editingRecordId ? 'Edit Maintenance Schedule' : 'Create Maintenance Record'}</Text>
                  <Text style={styles.muted}>{editingRecordId ? 'Update the due date, mileage, priority, or status for this schedule.' : 'Saved to the existing maintenance workflow.'}</Text>
                </View>
                <Pressable onPress={() => { setCreateOpen(false); setEditingRecordId(null); }} style={{ padding: 8 }}>
                  <Text style={{ color: palette.chromeMuted, fontSize: 13, fontWeight: '900' }}>Close</Text>
                </Pressable>
              </View>

              <View style={{ gap: 8 }}>
                <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 1 }}>Equipment Type</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['Truck', 'Trailer', 'Other'] as const).map((item) => (
                    <Pressable
                      key={item}
                      onPress={() => updateEquipmentType(item)}
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 9,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: form.equipmentType === item ? palette.cyan : palette.hairline,
                        backgroundColor: form.equipmentType === item ? legacyColor(appearanceMode, 'rgba(34,211,238,0.14)') : legacyColor(appearanceMode, 'rgba(8,16,32,0.45)'),
                      }}
                    >
                      <Text style={{ color: form.equipmentType === item ? palette.cyan : palette.chromeMuted, fontSize: 12, fontWeight: '900' }}>{item}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <MaintenanceField label="Equipment Assigned" value={form.unit} onChangeText={(unit) => setForm((prev) => ({ ...prev, unit }))} placeholder={t("Truck, trailer, or unit number")} />
              <MaintenanceField label="Service Type" value={form.title} onChangeText={(title) => setForm((prev) => ({ ...prev, title }))} placeholder={t("Oil Service, DOT Inspection, Trailer Brakes")} />
              <MaintenanceField label="Due Date" value={form.due} onChangeText={(due) => setForm((prev) => ({ ...prev, due }))} placeholder={t("2026-07-30 or Jul 30, 2026")} />
              <MaintenanceField label="Due Mileage" value={form.dueMileage} onChangeText={(dueMileage) => setForm((prev) => ({ ...prev, dueMileage }))} placeholder="145000" keyboardType="numeric" />
              <MaintenanceField label="Estimated Cost" value={form.estimatedCost} onChangeText={(estimatedCost) => setForm((prev) => ({ ...prev, estimatedCost }))} placeholder="450" keyboardType="numeric" />

              <OptionGroup
                label="Priority"
                options={['Normal', 'High', 'Critical'] as const}
                value={form.priority}
                onChange={(priority) => setForm((prev) => ({ ...prev, priority }))}
              />
              <OptionGroup
                label="Status"
                options={['Upcoming', 'Needs Attention', 'Overdue', 'Completed', 'Out Of Service'] as const}
                value={form.status}
                onChange={(status) => setForm((prev) => ({ ...prev, status }))}
              />

              <MaintenanceField
                label="Notes"
                value={form.notes}
                onChangeText={(notes) => setForm((prev) => ({ ...prev, notes }))}
                placeholder={t("Optional notes for Fleet Maintenance")}
                multiline
              />

              <Pressable
                onPress={createMaintenanceRecord}
                disabled={savingRecord}
                style={{
                  alignItems: 'center',
                  paddingVertical: 14,
                  borderRadius: 16,
                  backgroundColor: savingRecord ? legacyColor(appearanceMode, 'rgba(148,163,184,0.18)') : legacyColor(appearanceMode, 'rgba(34,211,238,0.16)'),
                  borderWidth: 1,
                  borderColor: savingRecord ? palette.hairline : legacyColor(appearanceMode, 'rgba(34,211,238,0.36)'),
                }}
              >
                <Text style={{ color: savingRecord ? palette.chromeMuted : palette.cyan, fontSize: 13, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase' }}>
                  {savingRecord ? 'Saving Record…' : editingRecordId ? 'Update Maintenance Schedule' : 'Save Maintenance Record'}
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

type MaintenanceFieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'numeric';
  multiline?: boolean;
};

function MaintenanceField({ label, value, onChangeText, placeholder, keyboardType = 'default', multiline = false }: MaintenanceFieldProps) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 1 }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.chromeMuted}
        keyboardType={keyboardType}
        multiline={multiline}
        style={{
          minHeight: multiline ? 86 : 46,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: palette.hairline,
          backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.55)'),
          color: palette.chrome,
          paddingHorizontal: 14,
          paddingVertical: multiline ? 12 : 10,
          fontSize: 14,
          fontWeight: '700',
          textAlignVertical: multiline ? 'top' : 'center',
        }}
      />
    </View>
  );
}

type OptionGroupProps<T extends string> = {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
};

function OptionGroup<T extends string>({ label, options, value, onChange }: OptionGroupProps<T>) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 1 }}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((option) => (
          <Pressable
            key={option}
            onPress={() => onChange(option)}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: value === option ? palette.cyan : palette.hairline,
              backgroundColor: value === option ? legacyColor(appearanceMode, 'rgba(34,211,238,0.14)') : legacyColor(appearanceMode, 'rgba(8,16,32,0.45)'),
            }}
          >
            <Text style={{ color: value === option ? palette.cyan : palette.chromeMuted, fontSize: 12, fontWeight: '900' }}>{option}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
