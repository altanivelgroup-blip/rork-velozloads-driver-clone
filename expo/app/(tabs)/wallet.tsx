import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { AlertTriangle, Banknote, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock, CloudSun, DollarSign, Fuel, Gauge, Landmark, ReceiptText, type LucideIcon, MapPin, Route as RouteIcon, Send, ShieldCheck, Smartphone, Sparkles, Star, TrendingDown, TrendingUp, Wallet as WalletIcon } from 'lucide-react-native';
import { ActionButton, Card, Hero, LiveDot, MetricTile, Pill, ProgressBar, ScanSweep, Screen, SectionTitle, Stat, TelemetryBars, getUiStyles } from '@/components/ui';

import { useEcosystem } from '@/providers/ecosystem';
import { useAuth } from '@/providers/auth';
import { getFirebaseFirestore } from '@/services/firebase';
import { computeEarnings, computeEfficiency, computeRiskImpact } from '@/utils/earnings';
import { SEVERITY_LABEL, SEVERITY_TONE } from '@/utils/corridorRisk';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';
import MileageHistoryCard from '@/components/MileageHistoryCard';
import DriverBillingCard from '@/components/DriverBillingCard';

/** Weekly revenue is computed live from the driver's completed shipment history.
 *  No hardcoded demo bar heights or fabricated telemetry. */

/* ----------------------------- Payout methods ----------------------------- */

type PayoutStatus = 'Pending' | 'Saved' | 'Needs Review';
const PAYOUT_STATUS: PayoutStatus[] = ['Pending', 'Saved', 'Needs Review'];
const PAYOUT_STATUS_COLORVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  Pending: palette.yellow,
  Saved: palette.green,
  'Needs Review': palette.amber,
}; });

type PayoutKey = 'ach' | 'zelle' | 'cash-app' | 'direct-deposit';

type PField = {
  key: string;
  label: string;
  type?: 'text' | 'select';
  options?: string[];
  placeholder?: string;
  keyboardType?: 'default' | 'numeric' | 'email-address' | 'phone-pad';
  /** Sensitive bank value — masked, never persisted, cleared after save. */
  secure?: boolean;
};

type PayoutMethodDef = {
  key: PayoutKey;
  label: string;
  icon: LucideIcon;
  hint: string;
  fields: PField[];
};

const ACCOUNT_TYPES = ['Checking', 'Savings', 'Business Checking'];

const PAYOUT_METHODS: PayoutMethodDef[] = [
  {
    key: 'ach',
    label: 'ACH',
    icon: Landmark,
    hint: 'Bank transfer',
    fields: [
      { key: 'accountHolderName', label: 'Account holder name', placeholder: 'e.g. Robert Alvarez' },
      { key: 'bankName', label: 'Bank name', placeholder: 'e.g. Chase' },
      { key: 'accountType', label: 'Account type', type: 'select', options: ACCOUNT_TYPES },
      { key: 'routingNumber', label: 'Routing number', placeholder: '9 digits', keyboardType: 'numeric', secure: true },
      { key: 'accountNumber', label: 'Account number', placeholder: 'Account number', keyboardType: 'numeric', secure: true },
      { key: 'confirmAccountNumber', label: 'Confirm account number', placeholder: 'Re-enter account number', keyboardType: 'numeric', secure: true },
      { key: 'nickname', label: 'Payout nickname', placeholder: 'e.g. Primary payout' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'zelle',
    label: 'Zelle',
    icon: Send,
    hint: 'Email or phone',
    fields: [
      { key: 'recipientName', label: 'Recipient name', placeholder: 'e.g. Robert Alvarez' },
      { key: 'zelleEmail', label: 'Zelle email', placeholder: 'name@email.com', keyboardType: 'email-address' },
      { key: 'zellePhone', label: 'Zelle phone', placeholder: '(555) 555-0144', keyboardType: 'phone-pad' },
      { key: 'bankName', label: 'Bank name (optional)', placeholder: 'e.g. Wells Fargo' },
      { key: 'preferredContact', label: 'Preferred Zelle contact', type: 'select', options: ['Email', 'Phone'] },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'cash-app',
    label: 'Cash App',
    icon: Smartphone,
    hint: '$cashtag payout',
    fields: [
      { key: 'accountHolderName', label: 'Account holder name', placeholder: 'e.g. Robert Alvarez' },
      { key: 'cashtag', label: 'Cash App $cashtag', placeholder: 'e.g. $DriverTag' },
      { key: 'email', label: 'Cash App email (optional)', placeholder: 'name@email.com', keyboardType: 'email-address' },
      { key: 'phone', label: 'Cash App phone (optional)', placeholder: '(555) 555-0144', keyboardType: 'phone-pad' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'direct-deposit',
    label: 'Direct Deposit',
    icon: Banknote,
    hint: 'Bank deposit',
    fields: [
      { key: 'payeeName', label: 'Payee name', placeholder: 'e.g. Alta Nivel Group LLC' },
      { key: 'bankName', label: 'Bank name', placeholder: 'e.g. Wells Fargo' },
      { key: 'accountType', label: 'Account type', type: 'select', options: ACCOUNT_TYPES },
      { key: 'routingNumber', label: 'Routing number', placeholder: '9 digits', keyboardType: 'numeric', secure: true },
      { key: 'accountNumber', label: 'Account number', placeholder: 'Account number', keyboardType: 'numeric', secure: true },
      { key: 'confirmAccountNumber', label: 'Confirm account number', placeholder: 'Re-enter account number', keyboardType: 'numeric', secure: true },
      { key: 'nickname', label: 'Direct deposit nickname', placeholder: 'e.g. Settlement deposit' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
];

const SENSITIVE_KEYS = ['routingNumber', 'accountNumber', 'confirmAccountNumber'];
const onlyDigits = (s: string | undefined): string => (s ?? '').replace(/\D/g, '');

type SettlementStatus = 'Completed' | 'Pending Review' | 'Processing' | 'Failed' | 'Draft';

type WalletSettlementLoad = {
  id: string;
  shipmentId?: string;
  loadNumber: string;
  pickup: string;
  delivery: string;
  loadedMiles?: number;
  rpm?: number;
  carrierPay?: number;
  settlementStatus: string;
};

type WalletSettlement = {
  id: string;
  settlementNumber: string;
  status: SettlementStatus;
  depositDate?: string;
  netDeposit?: number;
  paymentMethod?: string;
  depositReference?: string;
  verified: boolean;
  breakdown: {
    grossRevenue?: number;
    fuelAdvances?: number;
    fuelCharges?: number;
    tolls?: number;
    adjustments?: number;
    bonuses?: number;
    deductions?: number;
    netSettlement?: number;
  };
  summary: {
    totalLoads?: number;
    loadedMiles?: number;
    deadheadMiles?: number;
    averageRpm?: number;
    totalRevenue?: number;
    totalDeductions?: number;
    finalNetDeposit?: number;
  };
  loads: WalletSettlementLoad[];
};

type SettlementDoc = Record<string, unknown>;

function asText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[$,]/g, '').trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function asMoney(value: unknown): number | undefined {
  const parsed = asNumber(value);
  return parsed === undefined ? undefined : Math.round(parsed);
}

function timestampMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'number') return value;
  if (typeof value === 'object') {
    const ts = value as { toDate?: () => Date; toMillis?: () => number; seconds?: number };
    if (typeof ts.toMillis === 'function') {
      try { return ts.toMillis(); } catch {}
    }
    if (typeof ts.toDate === 'function') {
      try { return ts.toDate().getTime(); } catch {}
    }
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  }
  return 0;
}

function asTimestampLabel(value: unknown): string | undefined {
  const ms = timestampMillis(value);
  if (ms > 0) return new Date(ms).toLocaleDateString();
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function normalizeSettlementStatus(value: unknown): SettlementStatus {
  const raw = asText(value)?.toLowerCase().replace(/[_-]+/g, ' ') ?? '';
  if (raw === 'completed' || raw === 'complete' || raw === 'paid' || raw === 'deposited') return 'Completed';
  if (raw.includes('review') || raw.includes('pending')) return 'Pending Review';
  if (raw.includes('fail') || raw.includes('reject')) return 'Failed';
  if (raw.includes('draft')) return 'Draft';
  return 'Processing';
}

function firstMoney(record: SettlementDoc | undefined, keys: string[]): number | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = asMoney(record[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function firstText(record: SettlementDoc | undefined, keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = asText(record[key]);
    if (value) return value;
  }
  return undefined;
}

function asRecord(value: unknown): SettlementDoc | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as SettlementDoc) : undefined;
}

function maskPayoutMethod(raw?: string): string | undefined {
  if (!raw) return undefined;
  const digits = onlyDigits(raw);
  if (digits.length > 4) return raw.replace(digits, `ending in ${digits.slice(-4)}`);
  return raw.replace(/\b\d{5,}\b/g, (match) => `ending in ${match.slice(-4)}`);
}

function buildSettlementLoad(input: unknown, shipments: ReturnType<typeof useEcosystem>['shipments']): WalletSettlementLoad | null {
  const rec = asRecord(input);
  const id = firstText(rec, ['shipmentId', 'loadId', 'id', 'documentId']);
  const shipment = id ? shipments.find((s) => s.id === id || (s as { loadId?: string; canonicalShipmentId?: string }).loadId === id || (s as { canonicalShipmentId?: string }).canonicalShipmentId === id) : undefined;
  const source = rec ?? (shipment as unknown as SettlementDoc | undefined);
  if (!source && !shipment) return null;
  const pickup = asRecord(source?.pickup) ?? asRecord(source?.origin) ?? shipment?.pickup ?? shipment?.origin;
  const delivery = asRecord(source?.delivery) ?? asRecord(source?.destination) ?? shipment?.delivery ?? shipment?.destination;
  const loadNumber = firstText(source, ['loadNumber', 'shipmentNumber', 'canonicalShipmentId', 'loadId', 'id']) ?? shipment?.loadNumber ?? id ?? 'Shipment';
  return {
    id: id ?? loadNumber,
    shipmentId: shipment?.id ?? id,
    loadNumber,
    pickup: [asText(pickup?.city), asText(pickup?.state)].filter(Boolean).join(', ') || 'Pickup not listed',
    delivery: [asText(delivery?.city), asText(delivery?.state)].filter(Boolean).join(', ') || 'Delivery not listed',
    loadedMiles: asMoney(source?.loadedMiles) ?? asMoney(source?.miles) ?? asMoney(source?.distanceMiles),
    rpm: asNumber(source?.rpm),
    carrierPay: firstMoney(source, ['carrierPay', 'payout', 'grossPayout', 'rate']),
    settlementStatus: firstText(source, ['settlementStatus', 'status']) ?? 'Included',
  };
}

function mapSettlementDoc(id: string, data: SettlementDoc, shipments: ReturnType<typeof useEcosystem>['shipments']): WalletSettlement | null {
  const status = normalizeSettlementStatus(data.status ?? data.settlementStatus ?? data.paymentStatus);
  if (status !== 'Completed') return null;
  const breakdown = asRecord(data.breakdown) ?? asRecord(data.financials) ?? data;
  const summary = asRecord(data.summary) ?? data;
  const included = Array.isArray(data.includedLoads) ? data.includedLoads : Array.isArray(data.loads) ? data.loads : Array.isArray(data.shipments) ? data.shipments : [];
  const loadIds = Array.isArray(data.loadIds) ? data.loadIds : Array.isArray(data.shipmentIds) ? data.shipmentIds : [];
  const loads = [...included, ...loadIds].map((entry) => buildSettlementLoad(entry, shipments)).filter((entry): entry is WalletSettlementLoad => entry !== null);
  return {
    id,
    settlementNumber: firstText(data, ['settlementNumber', 'number', 'reference', 'id']) ?? id,
    status,
    depositDate: asTimestampLabel(data.depositDate ?? data.paidAt ?? data.completedAt ?? data.settlementDate),
    netDeposit: firstMoney(data, ['netDeposit', 'netSettlement', 'netPayout', 'amount']),
    paymentMethod: maskPayoutMethod(firstText(data, ['paymentMethod', 'payoutMethod', 'method', 'depositMethod'])),
    depositReference: firstText(data, ['depositReference', 'referenceId', 'traceId', 'achTraceId']),
    verified: data.verified === true || data.reconciled === true || data.verificationStatus === 'verified',
    breakdown: {
      grossRevenue: firstMoney(breakdown, ['grossRevenue', 'gross', 'totalRevenue']),
      fuelAdvances: firstMoney(breakdown, ['fuelAdvances', 'fuelAdvance']),
      fuelCharges: firstMoney(breakdown, ['fuelCharges', 'fuel', 'fuelCost']),
      tolls: firstMoney(breakdown, ['tolls', 'tollCharges']),
      adjustments: firstMoney(breakdown, ['adjustments', 'adjustmentTotal']),
      bonuses: firstMoney(breakdown, ['bonuses', 'bonusTotal']),
      deductions: firstMoney(breakdown, ['deductions', 'deductionTotal']),
      netSettlement: firstMoney(breakdown, ['netSettlement', 'netDeposit', 'netPayout', 'amount']),
    },
    summary: {
      totalLoads: asMoney(summary.totalLoads) ?? (loads.length > 0 ? loads.length : undefined),
      loadedMiles: firstMoney(summary, ['loadedMiles', 'totalLoadedMiles']),
      deadheadMiles: firstMoney(summary, ['deadheadMiles', 'totalDeadheadMiles']),
      averageRpm: asNumber(summary.averageRpm ?? summary.avgRpm),
      totalRevenue: firstMoney(summary, ['totalRevenue', 'grossRevenue']),
      totalDeductions: firstMoney(summary, ['totalDeductions', 'deductions']),
      finalNetDeposit: firstMoney(summary, ['finalNetDeposit', 'netDeposit', 'netSettlement', 'netPayout']),
    },
    loads,
  };
}

function settlementSortKey(row: SettlementDoc): number {
  return Math.max(
    timestampMillis(row.depositDate),
    timestampMillis(row.paidAt),
    timestampMillis(row.completedAt),
    timestampMillis(row.settlementDate),
    timestampMillis(row.updatedAt),
  );
}

function moneyLabel(value?: number): string {
  return value === undefined ? '—' : `$${value.toLocaleString()}`;
}

function valueLabel(value?: number, suffix = ''): string {
  return value === undefined ? '—' : `${Number.isInteger(value) ? value.toLocaleString() : value.toFixed(2)}${suffix}`;
}

const payoutFieldLabelStyleVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  color: palette.chromeMuted,
  fontSize: 11,
  fontWeight: '900' as const,
  letterSpacing: 1,
  textTransform: 'uppercase' as const,
}; });

const payoutInputStyleVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  backgroundColor: palette.cloud,
  borderRadius: 12,
  borderWidth: 1,
  borderColor: palette.hairline,
  paddingHorizontal: 14,
  paddingVertical: 12,
  color: appearanceMode === "tactical" ? palette.white : palette.ink,
  fontSize: 15,
  fontWeight: '700' as const,
}; });

/**
 * Tactical efficiency ring rendered without SVG — a hairline track plus a
 * tone-driven progress arc made of overlapping rotated halves. Lightweight,
 * matches the cockpit aesthetic.
 */
function EfficiencyRing({ score, tier, size = 132 }: { score: number; tier: string; size?: number }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { t } = useLanguage();
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const color = clamped >= 88 ? palette.cyan : clamped >= 72 ? palette.green : clamped >= 55 ? palette.yellow : palette.red;
  const angle = (clamped / 100) * 360;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1600, useNativeDriver: true }),
      ]),
    ).start();
  }, [pulse]);
  const stroke = 10;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          width: size + 22,
          height: size + 22,
          borderRadius: (size + 22) / 2,
          backgroundColor: color,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.05, 0.18] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.04] }) }],
        }}
      />
      <View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: stroke, borderColor: legacyColor(appearanceMode, 'rgba(120,170,255,0.12)') }} />
      <View style={{ position: 'absolute', width: size, height: size, transform: [{ rotate: '-90deg' }] }}>
        <View style={{ position: 'absolute', left: 0, top: 0, width: size / 2, height: size, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, borderRadius: size / 2, borderWidth: stroke, borderColor: 'transparent', borderTopColor: color, borderLeftColor: color, transform: [{ rotate: `${Math.min(180, angle)}deg` }] }} />
        </View>
        {angle > 180 ? (
          <View style={{ position: 'absolute', right: 0, top: 0, width: size / 2, height: size, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', right: 0, top: 0, width: size, height: size, borderRadius: size / 2, borderWidth: stroke, borderColor: 'transparent', borderTopColor: color, borderRightColor: color, transform: [{ rotate: `${angle - 180}deg` }] }} />
          </View>
        ) : null}
      </View>
      <View style={{ alignItems: 'center' }}>
        <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase' }}>Efficiency</Text>
        <Text style={{ color: palette.chrome, fontSize: 34, fontWeight: '900', letterSpacing: -0.8, marginTop: 2 }}>{clamped}</Text>
        <Text style={{ color, fontSize: 10, fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 2 }}>{t(tier)}</Text>
      </View>
    </View>
  );
}

export default function WalletScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const PAYOUT_STATUS_COLOR = PAYOUT_STATUS_COLORVariants[appearanceMode];
  const payoutFieldLabelStyle = payoutFieldLabelStyleVariants[appearanceMode];
  const payoutInputStyle = payoutInputStyleVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const { t } = useLanguage();
  const router = useRouter();
  const { user } = useAuth();
  const { activeShipment, shipments, loadDriverPayoutMethods, saveDriverPayoutMethod, loadDriverTruckProfile, saveDriverDefaultPayout, loadDriverDefaultPayout } = useEcosystem();
  const [truckProfile, setTruckProfile] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    let alive = true;
    loadDriverTruckProfile()
      .then((tp) => {
        if (alive) setTruckProfile(tp);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [loadDriverTruckProfile]);

  const earnings = useMemo(() => computeEarnings(activeShipment, truckProfile), [activeShipment, truckProfile]);
  const risk = useMemo(() => computeRiskImpact(activeShipment), [activeShipment]);
  const efficiency = useMemo(() => computeEfficiency(earnings, risk), [earnings, risk]);

  const riskTone = SEVERITY_TONE[risk.severity];
  const riskColor = riskTone === 'green' ? palette.green : riskTone === 'yellow' ? palette.yellow : riskTone === 'red' ? palette.red : palette.purple;

  // Risk-adjusted net: subtract delay cost + RPM penalty exposure.
  const exposure = risk.delayCost + Math.round(risk.rpmPenalty * earnings.loadedMiles);
  const adjustedNet = earnings.net - exposure;
  const dhRatioPct = Math.round((earnings.deadheadMiles / Math.max(1, earnings.loadedMiles + earnings.deadheadMiles)) * 100);

  const corridorLabel = activeShipment?.origin && activeShipment?.destination
    ? `${activeShipment.origin.city} → ${activeShipment.destination.city}`
    : 'No active corridor';

  // --- Payout method setup state ---
  const [openMethod, setOpenMethod] = useState<PayoutKey | null>(null);
  const [forms, setForms] = useState<Record<string, { status: PayoutStatus; values: Record<string, string> }>>({});
  const [summaries, setSummaries] = useState<Record<string, { summary: string; status: PayoutStatus }>>({});
  const [defaultPayoutKey, setDefaultPayoutKey] = useState<string | null>(null);
  const [savingMethod, setSavingMethod] = useState<boolean>(false);
  const [savingDefault, setSavingDefault] = useState<boolean>(false);
  const [lastSettlement, setLastSettlement] = useState<WalletSettlement | null>(null);
  const [settlementHistory, setSettlementHistory] = useState<WalletSettlement[]>([]);
  const [expandedSettlements, setExpandedSettlements] = useState<Set<string>>(new Set());
  const [settlementLoaded, setSettlementLoaded] = useState<boolean>(false);

  const activeMethod = useMemo(() => PAYOUT_METHODS.find((m) => m.key === openMethod) ?? null, [openMethod]);

  // Rehydrate saved (masked) payout methods so summaries + editable fields reload.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await loadDriverPayoutMethods();
        if (!alive) return;
        const nextSummaries: Record<string, { summary: string; status: PayoutStatus }> = {};
        const nextForms: Record<string, { status: PayoutStatus; values: Record<string, string> }> = {};
        Object.entries(data).forEach(([slug, rec]) => {
          const storedStatus = rec.status as string;
          const status: PayoutStatus = storedStatus === 'Verified'
            ? 'Saved'
            : (PAYOUT_STATUS as string[]).includes(storedStatus) ? storedStatus as PayoutStatus : 'Pending';
          const summary = typeof rec.summary === 'string' ? rec.summary : '';
          if (summary) nextSummaries[slug] = { summary, status };
          const values: Record<string, string> = {};
          Object.entries(rec).forEach(([k, v]) => {
            if (SENSITIVE_KEYS.includes(k)) return;
            if (k === 'summary' || k === 'status' || k === 'method' || k === 'updatedAt' || k === 'uploadedBy') return;
            if (typeof v === 'string' || typeof v === 'number') values[k] = String(v);
          });
          nextForms[slug] = { status, values };
        });
        setSummaries(nextSummaries);
        setForms((prev) => ({ ...nextForms, ...prev }));
      } catch (e) {
        console.log('[wallet] payout methods load failed', e);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadDriverPayoutMethods]);

  // Rehydrate the driver's default payout method selection.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const key = await loadDriverDefaultPayout();
        if (alive) setDefaultPayoutKey(key);
      } catch (e) {
        console.log('[wallet] default payout load failed', e);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadDriverDefaultPayout]);

  useEffect(() => {
    let alive = true;
    setSettlementLoaded(false);
    (async () => {
      if (!user) {
        setLastSettlement(null);
        setSettlementLoaded(true);
        return;
      }
      try {
        const db = getFirebaseFirestore();
        const snap = await getDocs(query(collection(db, 'walletPayouts'), where('driverId', '==', user.uid), limit(25)));
        if (!alive) return;
        const completed = snap.docs
          .map((d) => ({ id: d.id, data: d.data() as SettlementDoc }))
          .sort((a, b) => settlementSortKey(b.data) - settlementSortKey(a.data))
          .map((row) => mapSettlementDoc(row.id, row.data, shipments))
          .filter((row): row is WalletSettlement => row !== null);
        setLastSettlement(completed[0] ?? null);
        setSettlementHistory(completed.slice(1));
      } catch (e) {
        console.log('[wallet] last settlement load failed', e);
        if (alive) { setLastSettlement(null); setSettlementHistory([]); }
      } finally {
        if (alive) setSettlementLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [user, shipments]);

  const toggleSettlementExpanded = (id: string) => {
    setExpandedSettlements((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const payoutFormFor = (m: PayoutMethodDef): { status: PayoutStatus; values: Record<string, string> } =>
    forms[m.key] ?? { status: 'Pending', values: {} };

  const setPayoutField = (key: PayoutKey, fieldKey: string, value: string) => {
    setForms((prev) => {
      const current = prev[key] ?? { status: 'Pending' as PayoutStatus, values: {} };
      return { ...prev, [key]: { ...current, values: { ...current.values, [fieldKey]: value } } };
    });
  };

  const setPayoutStatus = (key: PayoutKey, status: PayoutStatus) => {
    setForms((prev) => {
      const current = prev[key] ?? { status, values: {} };
      return { ...prev, [key]: { ...current, status } };
    });
  };

  const handleSetDefaultPayout = async (key: PayoutKey) => {
    const newDefault = defaultPayoutKey === key ? null : key;
    setSavingDefault(true);
    try {
      const ok = await saveDriverDefaultPayout(newDefault);
      if (!ok) {
        Alert.alert(t('Sign in required'), t('Please sign in to manage payout preferences.'));
        return;
      }
      setDefaultPayoutKey(newDefault);
    } catch (e) {
      Alert.alert(t('Could not update'), e instanceof Error ? e.message : t('Default payout preference could not be saved.'));
    } finally {
      setSavingDefault(false);
    }
  };

  const handlePayoutSave = async (m: PayoutMethodDef) => {
    const form = payoutFormFor(m);
    const v = form.values;
    const status = form.status;
    const errs: string[] = [];

    if (m.key === 'ach' || m.key === 'direct-deposit') {
      const holder = m.key === 'ach' ? v.accountHolderName : v.payeeName;
      if (!holder?.trim()) errs.push(m.key === 'ach' ? 'Account holder name is required.' : 'Payee name is required.');
      if (!v.bankName?.trim()) errs.push('Bank name is required.');
      if (onlyDigits(v.routingNumber).length !== 9) errs.push('Routing number must be 9 digits.');
      if (!onlyDigits(v.accountNumber)) errs.push('Account number is required.');
      if (v.accountNumber !== v.confirmAccountNumber) errs.push('Account numbers do not match.');
    }
    if (m.key === 'zelle') {
      if (!v.recipientName?.trim()) errs.push('Recipient name is required.');
      if (!v.zelleEmail?.trim() && !v.zellePhone?.trim()) errs.push('Zelle requires an email or phone.');
    }
    if (m.key === 'cash-app') {
      if (!v.accountHolderName?.trim()) errs.push('Account holder name is required.');
      if (!v.cashtag?.trim()) errs.push('Cash App $cashtag is required.');
    }
    if (errs.length > 0) {
      Alert.alert(t('Check details'), errs.map((error) => t(error)).join('\n'));
      return;
    }

    let meta: Record<string, unknown> = {};
    let summary = '';
    if (m.key === 'ach' || m.key === 'direct-deposit') {
      const accountLast4 = onlyDigits(v.accountNumber).slice(-4);
      const routingLast4 = onlyDigits(v.routingNumber).slice(-4);
      meta = {
        accountHolderName: v.accountHolderName ?? '',
        payeeName: v.payeeName ?? '',
        bankName: v.bankName ?? '',
        accountType: v.accountType ?? '',
        routingLast4,
        accountLast4,
        nickname: v.nickname ?? '',
        notes: v.notes ?? '',
        status,
      };
      summary = `${m.label} • ${v.bankName ?? 'Bank'} • ****${accountLast4} • ${status}`;
    } else if (m.key === 'zelle') {
      const phoneLast4 = onlyDigits(v.zellePhone).slice(-4);
      meta = {
        recipientName: v.recipientName ?? '',
        zelleEmail: v.zelleEmail ?? '',
        zellePhone: v.zellePhone ?? '',
        bankName: v.bankName ?? '',
        preferredContact: v.preferredContact ?? '',
        phoneLast4,
        notes: v.notes ?? '',
        status,
      };
      const usePhone = v.preferredContact === 'Phone' || !v.zelleEmail?.trim();
      const contact = usePhone && phoneLast4 ? `phone ending ${phoneLast4}` : (v.zelleEmail?.trim() || (phoneLast4 ? `phone ending ${phoneLast4}` : 'contact'));
      summary = `Zelle • ${contact} • ${status}`;
    } else {
      meta = {
        accountHolderName: v.accountHolderName ?? '',
        cashtag: v.cashtag ?? '',
        email: v.email ?? '',
        phone: v.phone ?? '',
        notes: v.notes ?? '',
        status,
      };
      summary = `Cash App • ${v.cashtag ?? ''} • ${status}`;
    }
    meta.summary = summary;

    setSavingMethod(true);
    try {
      const ok = await saveDriverPayoutMethod(m.label, meta);
      if (!ok) {
        Alert.alert(t('Sign in required'), t('Please sign in to save payout methods.'));
        return;
      }
      // Drop sensitive bank numbers from local state so they are never re-displayed.
      setForms((prev) => {
        const current = prev[m.key];
        if (!current) return prev;
        const cleaned = { ...current.values };
        SENSITIVE_KEYS.forEach((k) => delete cleaned[k]);
        return { ...prev, [m.key]: { ...current, values: cleaned } };
      });
      setSummaries((prev) => ({ ...prev, [m.key]: { summary, status } }));
      Alert.alert(t('Saved'), t('{method} payout method saved to your driver profile.', { method: t(m.label) }));
      setOpenMethod(null);
    } catch (e) {
      Alert.alert(t('Save failed'), e instanceof Error ? e.message : t('Could not save payout method.'));
    } finally {
      setSavingMethod(false);
    }
  };

  if (activeMethod) {
    const form = payoutFormFor(activeMethod);
    const Icon = activeMethod.icon;
    return (
      <Screen>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 160 }]} keyboardShouldPersistTaps="handled">
            <Pressable
              onPress={() => setOpenMethod(null)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}
              hitSlop={10}
            >
              <ChevronLeft color={palette.cyan} size={20} />
              <Text style={{ color: palette.cyan, fontSize: 13, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' }}>{t('Payout Methods')}</Text>
            </Pressable>

            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: palette.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon color={palette.cyan} size={24} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: appearanceMode === "tactical" ? palette.white : palette.ink, fontWeight: '900', fontSize: 20, letterSpacing: -0.3 }}>{t(activeMethod.label)}</Text>
                  <Text style={styles.muted}>{t('{hint} • saved to your driver profile', { hint: t(activeMethod.hint) })}</Text>
                </View>
              </View>
            </Card>

            <Card>
              <Text style={payoutFieldLabelStyle}>Status</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                {PAYOUT_STATUS.map((s) => {
                  const selected = form.status === s;
                  const color = PAYOUT_STATUS_COLOR[s];
                  return (
                    <Pressable
                      key={s}
                      onPress={() => setPayoutStatus(activeMethod.key, s)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: selected ? color : `${color}55`, backgroundColor: selected ? `${color}22` : legacyColor(appearanceMode, 'rgba(8,16,32,0.5)') }}
                    >
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
                      <Text style={{ color: selected ? (appearanceMode === "tactical" ? palette.white : palette.ink) : color, fontSize: 11, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' }}>{s}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </Card>

            <Card>
              <View style={{ gap: 18 }}>
                {activeMethod.fields.map((field) => (
                  <View key={field.key} style={{ gap: 8 }}>
                    <Text style={payoutFieldLabelStyle}>{t(field.label)}</Text>
                    {field.type === 'select' && field.options ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {field.options.map((opt) => {
                          const selected = form.values[field.key] === opt;
                          return (
                            <Pressable
                              key={opt}
                              onPress={() => setPayoutField(activeMethod.key, field.key, opt)}
                              style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: selected ? palette.cyan : palette.hairline, backgroundColor: selected ? legacyColor(appearanceMode, 'rgba(34,211,238,0.16)') : palette.cloud }}
                            >
                              <Text style={{ color: selected ? (appearanceMode === "tactical" ? palette.white : palette.ink) : palette.muted, fontSize: 14, fontWeight: '800' }}>{t(opt)}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : (
                      <TextInput
                        value={form.values[field.key] ?? ''}
                        onChangeText={(t) => setPayoutField(activeMethod.key, field.key, t)}
                        placeholder={field.placeholder ? t(field.placeholder) : undefined}
                        placeholderTextColor={palette.muted}
                        keyboardType={field.keyboardType ?? 'default'}
                        secureTextEntry={field.secure}
                        autoCapitalize={field.keyboardType === 'email-address' ? 'none' : field.key === 'notes' ? 'sentences' : 'words'}
                        style={payoutInputStyle}
                      />
                    )}
                  </View>
                ))}
              </View>
            </Card>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
              <ShieldCheck color={palette.green} size={14} />
              <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700', flex: 1 }}>
                Bank numbers are masked after saving — only the last 4 digits are stored.
              </Text>
            </View>

            <ActionButton
              label={t(savingMethod ? 'Saving…' : 'Save payout method')}
              icon={CheckCircle2}
              tone="blue"
              onPress={() => { if (!savingMethod) handlePayoutSave(activeMethod); }}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Hero
          eyebrow="Earnings & ROI Intelligence"
          title={t('{amount} trip net', { amount: `$${earnings.net.toLocaleString()}` })}
          body={t('Live profitability across the {corridor} corridor — operational signals dollarized into trip-level ROI.', { corridor: corridorLabel })}
        />

        {user?.uid && <DriverBillingCard key={user.uid} driverId={user.uid} truckProfile={truckProfile} />}
        {user?.uid && <MileageHistoryCard key={user.uid} driverId={user.uid} />}

        {/* Trip Profitability cockpit */}
        <SectionTitle title={t('Trip Profitability')} action={t(earnings.hasShipment ? 'Live' : 'Demo')} />
        <Card>
          <ScanSweep tone="cyan" />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <EfficiencyRing score={efficiency.score} tier={efficiency.tier} />
            <View style={{ flex: 1, gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <MapPin color={palette.cyan} size={12} />
                <Text style={{ color: palette.cyan, fontSize: 10, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' }}>{corridorLabel}</Text>
              </View>
              <Text style={{ color: palette.chrome, fontSize: 28, fontWeight: '900', letterSpacing: -0.6 }}>${earnings.net.toLocaleString()}</Text>
              <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700' }}>{t(efficiency.hint)}</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                <Pill label={`RPM $${earnings.rpm.toFixed(2)}`} color={palette.cyan} />
                <Pill label={`All-in $${earnings.allInRpm.toFixed(2)}`} color={palette.blue} />
              </View>
            </View>
          </View>
          <View style={{ marginTop: 14 }}>
            <ProgressBar progress={efficiency.score / 100} tone={efficiency.tier === 'Elite' ? 'cyan' : efficiency.tier === 'Strong' ? 'green' : efficiency.tier === 'Steady' ? 'yellow' : 'red'} label={t('Operational Efficiency')} hint={`${efficiency.score} / 100`} />
          </View>
        </Card>

        {/* Breakdown */}
        <Card>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <MetricTile label="Payout" value={`$${earnings.payout.toLocaleString()}`} tone="green" icon={DollarSign} />
            <MetricTile label="Fuel" value={`$${earnings.fuel}`} tone="yellow" icon={Fuel} hint={`@ ~$3.95/gal`} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <MetricTile label="Tolls" value={`$${earnings.tolls}`} tone="blue" />
            <MetricTile label="Deadhead Fuel" value={`$${earnings.deadheadFuel}`} tone="purple" hint={`${earnings.deadheadMiles} mi`} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <MetricTile label="Net Profit" value={`$${earnings.net.toLocaleString()}`} tone="cyan" icon={Gauge} hint={`${earnings.totalMiles} mi total`} />
            <MetricTile label="Weekly Est." value={`$${earnings.weeklyEstimate.toLocaleString()}`} tone="blue" hint="rolling 7-day" />
          </View>
        </Card>

        <SectionTitle title={t('Last Settlement')} action={t(lastSettlement?.status ?? 'Wallet')} />
        <Card>
          <ScanSweep tone={lastSettlement?.verified ? 'cyan' : 'purple'} />
          {!settlementLoaded ? (
            <View style={{ gap: 8 }}>
              <Text style={{ color: palette.chrome, fontSize: 18, fontWeight: '900' }}>Loading settlement…</Text>
              <Text style={styles.muted}>Checking completed payout records.</Text>
            </View>
          ) : !lastSettlement ? (
            <View style={{ gap: 10 }}>
              <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: palette.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
                <ReceiptText color={palette.cyan} size={22} />
              </View>
              <Text style={{ color: palette.chrome, fontSize: 18, fontWeight: '900' }}>No completed settlements yet.</Text>
              <Text style={styles.muted}>Completed loads will appear here after payout processing.</Text>
            </View>
          ) : (
            <View style={{ gap: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: lastSettlement.verified ? legacyColor(appearanceMode, 'rgba(34,211,238,0.14)') : legacyColor(appearanceMode, 'rgba(245,158,11,0.14)'), alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: lastSettlement.verified ? `${palette.cyan}55` : `${palette.yellow}55` }}>
                  <ReceiptText color={lastSettlement.verified ? palette.cyan : palette.yellow} size={22} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' }}>{t('Settlement {number}', { number: lastSettlement.settlementNumber })}</Text>
                  <Text style={{ color: palette.chrome, fontSize: 26, fontWeight: '900', letterSpacing: -0.5, marginTop: 2 }}>{moneyLabel(lastSettlement.netDeposit ?? lastSettlement.breakdown.netSettlement)}</Text>
                  <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{t('{date} • {method}', { date: lastSettlement.depositDate ?? t('Deposit date pending'), method: lastSettlement.paymentMethod ?? t('Payout method not listed') })}</Text>
                </View>
                <Pill label={t(lastSettlement.status)} color={lastSettlement.status === 'Completed' ? palette.green : palette.yellow} />
              </View>

              {lastSettlement.depositReference ? (
                <View style={{ padding: 10, borderRadius: 12, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.55)'), borderWidth: 1, borderColor: palette.hairline }}>
                  <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' }}>Deposit Reference</Text>
                  <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '800', marginTop: 2 }}>{lastSettlement.depositReference}</Text>
                </View>
              ) : null}

              {defaultPayoutKey ? (
                <View style={{ padding: 8, borderRadius: 10, backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.07)'), borderWidth: 1, borderColor: `${palette.cyan}33`, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Star color={palette.cyan} size={12} fill={palette.cyan} />
                  <Text style={{ color: palette.cyan, fontSize: 11, fontWeight: '800' }}>
                    {(() => {
                      const def = PAYOUT_METHODS.find((pm) => pm.key === defaultPayoutKey);
                      return def ? t('Future settlements will use {method}', { method: t(def.label) }) : t('Default payout method configured');
                    })()}
                  </Text>
                </View>
              ) : null}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <MetricTile label="Loads" value={valueLabel(lastSettlement.summary.totalLoads)} tone="blue" />
                <MetricTile label="Loaded mi" value={valueLabel(lastSettlement.summary.loadedMiles)} tone="cyan" />
                <MetricTile label="Avg RPM" value={lastSettlement.summary.averageRpm === undefined ? '—' : `$${lastSettlement.summary.averageRpm.toFixed(2)}`} tone="green" />
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <MetricTile label="Revenue" value={moneyLabel(lastSettlement.summary.totalRevenue ?? lastSettlement.breakdown.grossRevenue)} tone="green" />
                <MetricTile label="Deductions" value={moneyLabel(lastSettlement.summary.totalDeductions ?? lastSettlement.breakdown.deductions)} tone="yellow" />
                <MetricTile label="Net Deposit" value={moneyLabel(lastSettlement.summary.finalNetDeposit ?? lastSettlement.netDeposit)} tone="cyan" />
              </View>

              <View style={{ padding: 12, borderRadius: 16, backgroundColor: lastSettlement.verified ? legacyColor(appearanceMode, 'rgba(16,185,129,0.12)') : legacyColor(appearanceMode, 'rgba(245,158,11,0.12)'), borderWidth: 1, borderColor: lastSettlement.verified ? `${palette.green}55` : `${palette.yellow}55`, flexDirection: 'row', gap: 10 }}>
                <ShieldCheck color={lastSettlement.verified ? palette.green : palette.yellow} size={18} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.chrome, fontWeight: '900' }}>{lastSettlement.verified ? 'Settlement Verified' : 'Settlement Pending Review'}</Text>
                  <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 2 }}>
                    {lastSettlement.verified ? 'This settlement has been reconciled against completed shipment records and payout calculations.' : 'Reconciliation is still pending against completed shipment records and payout calculations.'}
                  </Text>
                </View>
              </View>

              <View style={{ gap: 6 }}>
                <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 14 }}>Settlement Breakdown</Text>
                <SettlementLine label="Gross revenue" value={moneyLabel(lastSettlement.breakdown.grossRevenue)} />
                <SettlementLine label="Fuel advances" value={moneyLabel(lastSettlement.breakdown.fuelAdvances)} />
                <SettlementLine label="Fuel charges" value={moneyLabel(lastSettlement.breakdown.fuelCharges)} />
                <SettlementLine label="Tolls" value={moneyLabel(lastSettlement.breakdown.tolls)} />
                <SettlementLine label="Adjustments" value={moneyLabel(lastSettlement.breakdown.adjustments)} />
                <SettlementLine label="Bonuses" value={moneyLabel(lastSettlement.breakdown.bonuses)} />
                <SettlementLine label="Deductions" value={moneyLabel(lastSettlement.breakdown.deductions)} />
                <View style={{ height: 1, backgroundColor: palette.hairline, marginVertical: 4 }} />
                <SettlementLine label="Net settlement" value={moneyLabel(lastSettlement.breakdown.netSettlement ?? lastSettlement.netDeposit)} bold />
              </View>

              <View style={{ gap: 8 }}>
                <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 14 }}>Included Loads</Text>
                {lastSettlement.loads.length > 0 ? lastSettlement.loads.map((load) => (
                  <Pressable
                    key={`${lastSettlement.id}-${load.id}`}
                    onPress={() => {
                      if (load.shipmentId) router.push({ pathname: '/shipment-timeline', params: { id: load.shipmentId } } as never);
                    }}
                    style={{ padding: 12, borderRadius: 16, borderWidth: 1, borderColor: palette.hairline, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.5)'), flexDirection: 'row', alignItems: 'center', gap: 10 }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: appearanceMode === "tactical" ? palette.white : palette.ink, fontWeight: '900', fontSize: 14 }}>{load.loadNumber}</Text>
                      <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>{load.pickup} → {load.delivery}</Text>
                      <Text style={{ color: palette.cyan, fontSize: 11, fontWeight: '800', marginTop: 4 }}>{valueLabel(load.loadedMiles, ' mi')} • {load.rpm === undefined ? 'RPM —' : `$${load.rpm.toFixed(2)} RPM`} • {moneyLabel(load.carrierPay)}</Text>
                    </View>
                    <Pill label={load.settlementStatus} color={palette.green} />
                    {load.shipmentId ? <ChevronRight color={palette.muted} size={16} /> : null}
                  </Pressable>
                )) : (
                  <View style={{ padding: 12, borderRadius: 16, borderWidth: 1, borderColor: palette.hairline, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.5)') }}>
                    <Text style={styles.muted}>No traceable load rows were attached to this settlement record.</Text>
                  </View>
                )}
              </View>
            </View>
          )}
        </Card>

        {/* Settlement History */}
        <SectionTitle title={t('Settlement History')} action={settlementHistory.length > 0 ? t('{count} prior', { count: settlementHistory.length }) : t('None')} />
        <Card>
          {!settlementLoaded ? (
            <View style={{ gap: 8 }}>
              <Text style={{ color: palette.chrome, fontSize: 16, fontWeight: '900' }}>Loading history…</Text>
              <Text style={styles.muted}>Checking past payout records.</Text>
            </View>
          ) : settlementHistory.length === 0 ? (
            <View style={{ gap: 10, alignItems: 'center', paddingVertical: 8 }}>
              <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: palette.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Clock color={palette.muted} size={22} />
              </View>
              <Text style={{ color: palette.chrome, fontSize: 16, fontWeight: '900' }}>No settlement history yet.</Text>
              <Text style={[styles.muted, { textAlign: 'center' }]}>Completed payouts will appear here after processing.</Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {settlementHistory.map((settlement) => {
                const isExpanded = expandedSettlements.has(settlement.id);
                return (
                  <View key={settlement.id} style={{ borderRadius: 16, borderWidth: 1, borderColor: isExpanded ? `${palette.cyan}55` : palette.hairline, backgroundColor: isExpanded ? legacyColor(appearanceMode, 'rgba(34,211,238,0.04)') : legacyColor(appearanceMode, 'rgba(8,16,32,0.5)'), overflow: 'hidden' }}>
                    <Pressable
                      onPress={() => toggleSettlementExpanded(settlement.id)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 }}
                    >
                      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: settlement.verified ? legacyColor(appearanceMode, 'rgba(16,185,129,0.14)') : legacyColor(appearanceMode, 'rgba(245,158,11,0.14)'), alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: settlement.verified ? `${palette.green}55` : `${palette.yellow}55` }}>
                        <ReceiptText color={settlement.verified ? palette.green : palette.yellow} size={18} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={{ color: appearanceMode === "tactical" ? palette.white : palette.ink, fontWeight: '900', fontSize: 14 }}>{settlement.settlementNumber}</Text>
                          <Pill label={t(settlement.status)} color={palette.green} />
                        </View>
                        <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>
                          {t('{date} • {amount} • {method}', { date: settlement.depositDate ?? t('Date pending'), amount: moneyLabel(settlement.netDeposit ?? settlement.breakdown.netSettlement), method: settlement.paymentMethod ?? t('Method not listed') })}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 2 }}>
                        <Text style={{ color: palette.chrome, fontSize: 12, fontWeight: '800' }}>{settlement.summary.totalLoads === undefined ? '—' : t(settlement.summary.totalLoads === 1 ? '{count} load' : '{count} loads', { count: settlement.summary.totalLoads })}</Text>
                      </View>
                      <AnimatedExpandArrow expanded={isExpanded} />
                    </Pressable>
                    {isExpanded ? (
                      <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 10 }}>
                        <View style={{ height: 1, backgroundColor: palette.hairline }} />
                        {/* Summary metrics */}
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <MetricTile label="Loads" value={valueLabel(settlement.summary.totalLoads)} tone="blue" />
                          <MetricTile label="Loaded mi" value={valueLabel(settlement.summary.loadedMiles)} tone="cyan" />
                          <MetricTile label="Avg RPM" value={settlement.summary.averageRpm === undefined ? '—' : `$${settlement.summary.averageRpm.toFixed(2)}`} tone="green" />
                        </View>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <MetricTile label="Revenue" value={moneyLabel(settlement.summary.totalRevenue ?? settlement.breakdown.grossRevenue)} tone="green" />
                          <MetricTile label="Deductions" value={moneyLabel(settlement.summary.totalDeductions ?? settlement.breakdown.deductions)} tone="yellow" />
                          <MetricTile label="Net Deposit" value={moneyLabel(settlement.summary.finalNetDeposit ?? settlement.netDeposit)} tone="cyan" />
                        </View>
                        {/* Breakdown */}
                        <View style={{ gap: 4 }}>
                          <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 12 }}>Settlement Breakdown</Text>
                          <SettlementLine label="Gross revenue" value={moneyLabel(settlement.breakdown.grossRevenue)} />
                          <SettlementLine label="Fuel advances" value={moneyLabel(settlement.breakdown.fuelAdvances)} />
                          <SettlementLine label="Fuel charges" value={moneyLabel(settlement.breakdown.fuelCharges)} />
                          <SettlementLine label="Tolls" value={moneyLabel(settlement.breakdown.tolls)} />
                          <SettlementLine label="Adjustments" value={moneyLabel(settlement.breakdown.adjustments)} />
                          <SettlementLine label="Bonuses" value={moneyLabel(settlement.breakdown.bonuses)} />
                          <SettlementLine label="Deductions" value={moneyLabel(settlement.breakdown.deductions)} />
                          <View style={{ height: 1, backgroundColor: palette.hairline, marginVertical: 2 }} />
                          <SettlementLine label="Net settlement" value={moneyLabel(settlement.breakdown.netSettlement ?? settlement.netDeposit)} bold />
                        </View>
                        {/* Included Loads */}
                        <View style={{ gap: 6 }}>
                          <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 12 }}>Included Loads</Text>
                          {settlement.loads.length > 0 ? settlement.loads.map((load) => (
                            <Pressable
                              key={`${settlement.id}-${load.id}`}
                              onPress={() => {
                                if (load.shipmentId) router.push({ pathname: '/shipment-timeline', params: { id: load.shipmentId } } as never);
                              }}
                              style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: palette.hairline, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.4)'), flexDirection: 'row', alignItems: 'center', gap: 8 }}
                            >
                              <View style={{ flex: 1 }}>
                                <Text style={{ color: appearanceMode === "tactical" ? palette.white : palette.ink, fontWeight: '900', fontSize: 13 }}>{load.loadNumber}</Text>
                                <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '700', marginTop: 1 }} numberOfLines={1}>{load.pickup} → {load.delivery}</Text>
                                <Text style={{ color: palette.cyan, fontSize: 10, fontWeight: '800', marginTop: 2 }}>{valueLabel(load.loadedMiles, ' mi')} • {load.rpm === undefined ? 'RPM —' : `$${load.rpm.toFixed(2)} RPM`} • {moneyLabel(load.carrierPay)}</Text>
                              </View>
                              <Pill label={load.settlementStatus} color={palette.green} />
                              {load.shipmentId ? <ChevronRight color={palette.muted} size={14} /> : null}
                            </Pressable>
                          )) : (
                            <View style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: palette.hairline, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.4)') }}>
                              <Text style={styles.muted}>No traceable load rows attached to this settlement.</Text>
                            </View>
                          )}
                        </View>
                        {/* Verification banner */}
                        <View style={{ padding: 10, borderRadius: 12, backgroundColor: settlement.verified ? legacyColor(appearanceMode, 'rgba(16,185,129,0.12)') : legacyColor(appearanceMode, 'rgba(245,158,11,0.12)'), borderWidth: 1, borderColor: settlement.verified ? `${palette.green}55` : `${palette.yellow}55`, flexDirection: 'row', gap: 8 }}>
                          <ShieldCheck color={settlement.verified ? palette.green : palette.yellow} size={14} />
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 12 }}>{settlement.verified ? 'Settlement Verified' : 'Settlement Pending Review'}</Text>
                            <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '700', marginTop: 1 }}>
                              {settlement.verified ? 'Reconciled against completed shipment records and payout calculations.' : 'Reconciliation pending against completed shipment records.'}
                            </Text>
                          </View>
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </Card>

        {/* Loaded vs Deadhead split */}
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <RouteIcon color={palette.cyan} size={16} />
            <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 13, letterSpacing: 0.4 }}>Loaded vs Deadhead</Text>
            <View style={{ flex: 1 }} />
            <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '800' }}>{t('{percent}% deadhead', { percent: dhRatioPct })}</Text>
          </View>
          <View style={{ height: 14, borderRadius: 8, overflow: 'hidden', flexDirection: 'row', borderWidth: 1, borderColor: palette.hairline }}>
            <View style={{ flex: earnings.loadedMiles, backgroundColor: 'transparent' }}>
              <LinearGradient colors={[palette.cyan, palette.blue]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            </View>
            <View style={{ flex: Math.max(1, earnings.deadheadMiles), backgroundColor: 'transparent' }}>
              <LinearGradient colors={[legacyColor(appearanceMode, 'rgba(124,58,237,0.7)'), legacyColor(appearanceMode, 'rgba(124,58,237,0.35)')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: palette.cyan }} />
              <Text style={{ color: palette.chrome, fontSize: 11, fontWeight: '900' }}>{t('{count} loaded', { count: earnings.loadedMiles })}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: palette.purple }} />
              <Text style={{ color: palette.chrome, fontSize: 11, fontWeight: '900' }}>{t('{count} deadhead', { count: earnings.deadheadMiles })}</Text>
            </View>
          </View>
        </Card>

        {/* Risk-adjusted ROI */}
        <SectionTitle title={t('Risk-Adjusted ROI')} action={t(SEVERITY_LABEL[risk.severity])} />
        <Card style={{ borderColor: `${riskColor}66`, borderWidth: 1.2 }}>
          <ScanSweep tone={risk.severity === 'low' ? 'cyan' : 'purple'} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: `${riskColor}1A`, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: `${riskColor}55` }}>
              <CloudSun color={riskColor} size={22} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 14 }}>{t('Corridor exposure: {severity}', { severity: t(SEVERITY_LABEL[risk.severity]) })}</Text>
              <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 2 }}>Operational signals translated into trip-level dollars.</Text>
            </View>
            <Pill label={`${risk.score}/100`} color={riskColor} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            <MetricTile label="Delay Exposure" value={`+${risk.delayMinutes}m`} tone={riskTone === 'green' ? 'green' : riskTone === 'yellow' ? 'yellow' : 'red'} icon={Clock} />
            <MetricTile label="Delay Cost" value={`-$${risk.delayCost}`} tone="red" icon={TrendingDown} />
            <MetricTile label="RPM Erosion" value={`-$${risk.rpmPenalty.toFixed(2)}`} tone="purple" hint="per mi" />
          </View>
          <View style={{ marginTop: 12, padding: 12, borderRadius: 14, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.55)'), borderWidth: 1, borderColor: palette.hairline, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Sparkles color={palette.cyan} size={12} />
              <Text style={{ color: palette.cyan, fontSize: 10, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' }}>AI Profit Co-Pilot</Text>
            </View>
            {risk.notes.map((n, i) => {
              const [title, summary] = n.split(': ', 2);
              return (
                <Text key={i} style={{ color: palette.chrome, fontSize: 12, fontWeight: '700' }} numberOfLines={2}>
                  • {title && summary ? t('{title}: {summary}', { title: t(title), summary: t(summary) }) : t(n)}
                </Text>
              );
            })}
          </View>
          <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' }}>Risk-Adjusted Net</Text>
              <Text style={{ color: adjustedNet >= earnings.net * 0.85 ? palette.green : adjustedNet >= earnings.net * 0.65 ? palette.yellow : palette.red, fontSize: 24, fontWeight: '900', letterSpacing: -0.5, marginTop: 2 }}>${adjustedNet.toLocaleString()}</Text>
              <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700', marginTop: 2 }}>{t('vs {amount} baseline • -{exposure} exposure', { amount: `$${earnings.net.toLocaleString()}`, exposure: `$${exposure}` })}</Text>
            </View>
            <TelemetryBars tone={risk.severity === 'low' ? 'green' : 'cyan'} bars={5} />
          </View>
        </Card>

        {/* Efficiency breakdown */}
        <SectionTitle title={t('Efficiency Signals')} />
        <Card>
          <ProgressBar progress={efficiency.rpmComponent / 100} tone="cyan" label="RPM Strength" hint={`$${earnings.rpm.toFixed(2)}/mi`} />
          <View style={{ height: 10 }} />
          <ProgressBar progress={efficiency.deadheadComponent / 100} tone={efficiency.deadheadComponent >= 75 ? 'green' : 'yellow'} label="Deadhead Discipline" hint={t('{percent}% empty', { percent: dhRatioPct })} />
          <View style={{ height: 10 }} />
          <ProgressBar progress={efficiency.riskComponent / 100} tone={efficiency.riskComponent >= 75 ? 'green' : efficiency.riskComponent >= 50 ? 'yellow' : 'red'} label="Corridor Stability" hint={SEVERITY_LABEL[risk.severity]} />
        </Card>

        {/* Weekly revenue — derived from live shipment data, not fabricated */}
        <SectionTitle title={t('Weekly Revenue')} action={t(earnings.hasShipment ? 'Live' : 'No active trip')} />
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TrendingUp color={palette.cyan} size={18} />
            <Text style={{ fontWeight: '900', fontSize: 16, color: palette.chrome, flex: 1 }}>7-Day Revenue</Text>
            <LiveDot tone={earnings.hasShipment ? 'green' : 'yellow'} size={6} />
          </View>
          {earnings.hasShipment ? (
            <View style={{ marginTop: 14, flexDirection: 'row', gap: 12 }}>
              <Stat label="Weekly est." value={`$${earnings.weeklyEstimate.toLocaleString()}`} tone="green" />
              <Stat label="Avg RPM" value={`$${earnings.rpm.toFixed(2)}`} tone="cyan" />
              <Stat label="Total miles" value={`${earnings.totalMiles.toLocaleString()}`} tone="blue" />
            </View>
          ) : (
            <View style={{ marginTop: 14, gap: 8 }}>
              <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 16 }}>No active trip revenue.</Text>
              <Text style={styles.muted}>Weekly revenue will appear here once a shipment is accepted and in progress.</Text>
            </View>
          )}
        </Card>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Stat label="Avg RPM" value={`$${earnings.rpm.toFixed(2)}`} tone="cyan" />
          <Stat label="Fuel margin" value={`${Math.max(0, Math.round(((earnings.payout - earnings.fuel) / Math.max(1, earnings.payout)) * 100))}%`} tone="blue" />
        </View>

        <SectionTitle title={t('Payout Methods')} action={t('Set up')} />
        <Card>
          {/* Default payout header */}
          {Object.keys(summaries).length === 0 ? (
            <View style={{ gap: 8, marginBottom: 10 }}>
              <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: palette.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Landmark color={palette.cyan} size={20} />
              </View>
              <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 14 }}>Add a payout method to select a default payout destination.</Text>
            </View>
          ) : !defaultPayoutKey ? (
            <View style={{ padding: 10, borderRadius: 12, backgroundColor: legacyColor(appearanceMode, 'rgba(245,158,11,0.1)'), borderWidth: 1, borderColor: `${palette.yellow}44`, marginBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Star color={palette.yellow} size={14} />
              <Text style={{ color: palette.chrome, fontWeight: '700', fontSize: 12, flex: 1 }}>Select a default payout method for future settlements.</Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <WalletIcon color={palette.cyan} size={16} />
            <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 12, letterSpacing: 0.4 }}>Payout preferences • Managed in VelozOS</Text>
          </View>
          <View style={{ gap: 10 }}>
            {PAYOUT_METHODS.map((m) => {
              const saved = summaries[m.key];
              const isDefault = defaultPayoutKey === m.key;
              const Icon = m.icon;
              return (
                <Pressable
                  key={m.key}
                  onPress={() => setOpenMethod(m.key)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: isDefault ? 1.5 : 1, borderColor: isDefault ? palette.cyan : palette.hairline, backgroundColor: isDefault ? legacyColor(appearanceMode, 'rgba(34,211,238,0.08)') : legacyColor(appearanceMode, 'rgba(8,16,32,0.5)') }}
                >
                  <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: isDefault ? legacyColor(appearanceMode, 'rgba(34,211,238,0.18)') : palette.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon color={isDefault ? palette.cyan : palette.cyan} size={20} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ color: appearanceMode === "tactical" ? palette.white : palette.ink, fontWeight: '900', fontSize: 15 }}>{m.label}</Text>
                      {isDefault ? (
                        <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.18)') }}>
                          <Text style={{ color: palette.cyan, fontSize: 9, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' }}>Default</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>
                      {saved ? saved.summary : `Set up • ${m.hint}`}
                    </Text>
                  </View>
                  {saved ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Pill label={saved.status} color={PAYOUT_STATUS_COLOR[saved.status]} />
                      <Pressable
                        onPress={(e) => { e.stopPropagation(); handleSetDefaultPayout(m.key); }}
                        hitSlop={8}
                        style={{ padding: 4 }}
                      >
                        <Star color={isDefault ? palette.cyan : palette.muted} size={16} fill={isDefault ? palette.cyan : 'none'} />
                      </Pressable>
                    </View>
                  ) : <Pill label="Set up" color={palette.blue} />}
                  <ChevronRight color={palette.muted} size={18} />
                </Pressable>
              );
            })}
          </View>
        </Card>

        {risk.severity !== 'low' ? (
          <Card style={{ borderColor: `${riskColor}55`, borderWidth: 1 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <AlertTriangle color={riskColor} size={18} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.chrome, fontWeight: '900' }}>ROI awareness</Text>
                <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 4 }}>
                  Current corridor risk is dollarizing into ~${exposure} of trip exposure. Consider buffer time, alt routing, or backhaul repositioning to protect margin.
                </Text>
              </View>
              <WalletIcon color={statusColors.telemetry} size={18} />
            </View>
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

function AnimatedExpandArrow({ expanded }: { expanded: boolean }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const rotation = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(rotation, { toValue: expanded ? 1 : 0, duration: 200, useNativeDriver: true }).start();
  }, [expanded, rotation]);
  return (
    <Animated.View style={{ transform: [{ rotate: rotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
      <ChevronDown color={palette.muted} size={18} />
    </Animated.View>
  );
}

function SettlementLine({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5, gap: 12 }}>
      <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '800', flex: 1 }}>{label}</Text>
      <Text style={{ color: bold ? palette.green : palette.chrome, fontSize: bold ? 16 : 13, fontWeight: bold ? '900' : '800' }}>{value}</Text>
    </View>
  );
}
