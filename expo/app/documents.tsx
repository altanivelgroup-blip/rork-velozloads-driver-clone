import { useLanguage } from '@/providers/language';
import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import {
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Container,
  CreditCard,
  FileText,
  FileUp,
  Gauge,
  Landmark,
  LucideIcon,
  ScrollText,
  ShieldCheck,
} from 'lucide-react-native';
import { ActionButton, Card, Pill, Screen, SectionTitle, getUiStyles } from '@/components/ui';

import { LocalizedText as Text } from '@/components/LocalizedText';
import { useAuth } from '@/providers/auth';
import { useEcosystem } from '@/providers/ecosystem';
import { getFirebaseFirestore } from '@/services/firebase';
import { useDriverApproval } from '@/components/DriverApprovalCard';
import { collection, getDocs } from 'firebase/firestore';

type DocStatus = 'Needed' | 'Pending' | 'Active' | 'Approved' | 'Expired' | 'Optional';

const PHOTO_REQUIRED = new Set(['business', 'cdl', 'insurance', 'operating-authority', 'registration']);

const STATUS_OPTIONS: DocStatus[] = ['Optional', 'Needed', 'Pending', 'Active', 'Approved', 'Expired'];

const STATUS_COLORVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  Needed: palette.yellow,
  Pending: palette.amber,
  Active: palette.green,
  Approved: palette.cyan,
  Expired: palette.red,
  Optional: palette.muted,
}; });

type FieldType = 'text' | 'date' | 'select';

type FieldDef = {
  key: string;
  label: string;
  type?: FieldType;
  options?: string[];
  placeholder?: string;
  keyboardType?: 'default' | 'numeric';
};

type DocDef = {
  key: string;
  type: string;
  icon: LucideIcon;
  hint: string;
  defaultStatus: DocStatus;
  fields: FieldDef[];
};

const DOCS: DocDef[] = [
  {
    key: 'business',
    type: 'Business',
    icon: Building2,
    hint: 'Company profile, W-9 & tax documents',
    defaultStatus: 'Needed',
    fields: [
      { key: 'companyLegalName', label: 'Company legal name', placeholder: 'e.g. Alta Nivel Group LLC' },
      { key: 'dba', label: 'DBA / trade name', placeholder: 'e.g. Alta Nivel Logistics' },
      { key: 'ownerOperatorName', label: 'Owner / operator name', placeholder: 'e.g. Robert Alvarez' },
      { key: 'einLast4', label: 'EIN last 4 / tax reference', placeholder: 'e.g. 4821', keyboardType: 'numeric' },
      { key: 'w9Status', label: 'W-9 status', type: 'select', options: ['On File', 'Pending', 'Needed'] },
      { key: 'businessAddress', label: 'Business address', placeholder: 'e.g. 1200 Freight Ave' },
      { key: 'city', label: 'City', placeholder: 'e.g. Dallas' },
      { key: 'state', label: 'State', placeholder: 'e.g. TX' },
      { key: 'zip', label: 'ZIP', placeholder: 'e.g. 75201', keyboardType: 'numeric' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'cdl',
    type: 'CDL / Driver License',
    icon: CreditCard,
    hint: 'License credentials & class',
    defaultStatus: 'Needed',
    fields: [
      { key: 'licenseNumber', label: 'License number', placeholder: 'e.g. D1234567' },
      { key: 'state', label: 'State', placeholder: 'e.g. TX' },
      { key: 'cdlType', label: 'CDL or Non-CDL', type: 'select', options: ['CDL', 'Non-CDL'] },
      { key: 'class', label: 'Class', placeholder: 'e.g. Class A' },
      { key: 'expirationDate', label: 'Expiration date', type: 'date' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'insurance',
    type: 'Insurance',
    icon: ShieldCheck,
    hint: 'Coverage & policy details',
    defaultStatus: 'Needed',
    fields: [
      { key: 'provider', label: 'Insurance provider', placeholder: 'e.g. Progressive' },
      { key: 'policyNumber', label: 'Policy number', placeholder: 'e.g. POL-998877' },
      { key: 'coverageType', label: 'Coverage type', placeholder: 'e.g. Liability + Cargo' },
      { key: 'expirationDate', label: 'Expiration date', type: 'date' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'inspection-reports',
    type: 'Inspection Reports',
    icon: ClipboardCheck,
    hint: 'DOT / annual inspections',
    defaultStatus: 'Optional',
    fields: [
      { key: 'inspectionType', label: 'Inspection type', placeholder: 'e.g. DOT Annual' },
      { key: 'inspectionDate', label: 'Inspection date', type: 'date' },
      { key: 'result', label: 'Result', type: 'select', options: ['Pass', 'Fail', 'Pending'] },
      { key: 'nextInspectionDate', label: 'Next inspection date', type: 'date' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'operating-authority',
    type: 'Operating Authority',
    icon: Landmark,
    hint: 'DOT, MC & carrier authority',
    defaultStatus: 'Needed',
    fields: [
      { key: 'dotNumber', label: 'DOT number', placeholder: 'e.g. 1234567', keyboardType: 'numeric' },
      { key: 'mcNumber', label: 'MC number', placeholder: 'e.g. MC-654321' },
      { key: 'authorityStatus', label: 'Authority status', type: 'select', options: ['Active', 'Pending', 'Inactive', 'Revoked'] },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'permits',
    type: 'Permits',
    icon: ScrollText,
    hint: 'Special load permits only',
    defaultStatus: 'Optional',
    fields: [
      { key: 'permitType', label: 'Permit type', placeholder: 'e.g. Oversize Load' },
      { key: 'permitNumber', label: 'Permit number', placeholder: 'e.g. PM-44521' },
      { key: 'region', label: 'State / region', placeholder: 'e.g. TX, OK' },
      { key: 'expirationDate', label: 'Expiration date', type: 'date' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'registration',
    type: 'Registration',
    icon: FileText,
    hint: 'Truck registration record',
    defaultStatus: 'Needed',
    fields: [
      { key: 'unit', label: 'Registration unit', type: 'select', options: ['Truck'] },
      { key: 'plateNumber', label: 'Plate number', placeholder: 'e.g. ABC-1234' },
      { key: 'state', label: 'State', placeholder: 'e.g. TX' },
      { key: 'vin', label: 'VIN', placeholder: '17-character VIN' },
      { key: 'expirationDate', label: 'Expiration date', type: 'date' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'trailer-documents',
    type: 'Trailer Documents',
    icon: Container,
    hint: 'Trailer identity & compliance',
    defaultStatus: 'Optional',
    fields: [
      { key: 'trailerVin', label: 'Trailer VIN', placeholder: '17-character VIN' },
      { key: 'trailerPlate', label: 'Trailer plate', placeholder: 'e.g. TRL-5521' },
      { key: 'registrationState', label: 'Trailer registration state', placeholder: 'e.g. TX' },
      { key: 'registrationType', label: 'Trailer registration type', type: 'select', options: ['Standard', 'Permanent'] },
      { key: 'registrationExpiration', label: 'Registration expiration', type: 'date' },
      { key: 'inspectionExpiration', label: 'Inspection expiration', type: 'date' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
  {
    key: 'truck-profile',
    type: 'Truck Profile / MPG',
    icon: Gauge,
    hint: 'Make, model, dually & fuel economy',
    defaultStatus: 'Optional',
    fields: [
      { key: 'truckMake', label: 'Truck make', placeholder: 'e.g. Freightliner' },
      { key: 'truckModel', label: 'Truck model', placeholder: 'e.g. Cascadia' },
      { key: 'truckYear', label: 'Truck year', placeholder: 'e.g. 2021', keyboardType: 'numeric' },
      { key: 'truckType', label: 'Truck type', placeholder: 'e.g. Sleeper, Day Cab' },
      { key: 'rearWheelSetup', label: 'Rear wheel setup', type: 'select', options: ['Single Rear Wheel', 'Dually'] },
      { key: 'fuelType', label: 'Fuel type', type: 'select', options: ['Diesel', 'Gas'] },
      { key: 'mpgEmpty', label: 'Average MPG empty', placeholder: 'e.g. 8.5', keyboardType: 'numeric' },
      { key: 'mpgLoaded', label: 'Average MPG loaded', placeholder: 'e.g. 6.2', keyboardType: 'numeric' },
      { key: 'mpgTowing', label: 'Average MPG towing', placeholder: 'e.g. 5.4', keyboardType: 'numeric' },
      { key: 'tankSizeGallons', label: 'Tank size (gallons)', placeholder: 'e.g. 150', keyboardType: 'numeric' },
      { key: 'currentOdometer', label: 'Current odometer', placeholder: 'e.g. 412000', keyboardType: 'numeric' },
      { key: 'unitNumber', label: 'Unit number', placeholder: 'e.g. 104' },
      { key: 'notes', label: 'Notes', placeholder: 'Optional notes' },
    ],
  },
];

type FormState = { status: DocStatus; values: Record<string, string> };

const RECORD_META_KEYS = new Set(['docType', 'status', 'attachment', 'expiresAtIso', 'updatedAt', 'uploadedBy']);

function docSlug(type: string): string {
  return type.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

/** Map a saved status ("active", "Active", ...) to a wallet status. Unknown values fall back to Pending. */
function normalizeDocStatus(value: unknown): DocStatus {
  if (typeof value !== 'string') return 'Pending';
  const match = STATUS_OPTIONS.find((s) => s.toLowerCase() === value.trim().toLowerCase());
  return match ?? 'Pending';
}

export default function DocumentsScreen() {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const STATUS_COLOR = STATUS_COLORVariants[appearanceMode];
  const fieldLabelStyle = fieldLabelStyleVariants[appearanceMode];
  const inputStyle = inputStyleVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const { uploadDriverDocument, saveDriverDocumentMeta, saveDriverTruckProfile, loadDriverTruckProfile } = useEcosystem();
  const { updateProfile, user } = useAuth();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [forms, setForms] = useState<Record<string, FormState>>({});
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [photoOnFile, setPhotoOnFile] = useState<Record<string, boolean>>({});
  const [replacementTruckPhotoNeeded, setReplacementTruckPhotoNeeded] = useState(false);
  const [loadError, setLoadError] = useState<boolean>(false);

  // Rehydrate what is actually saved in drivers/{uid}/documents so badges show
  // real status instead of placeholders. This is the same record the Approval Agent reviews.
  const uid = user?.uid;
  const approval = useDriverApproval(uid, user?.displayName ?? undefined);
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    (async () => {
      try {
        const snap = await getDocs(collection(getFirebaseFirestore(), 'drivers', uid, 'documents'));
        if (!alive) return;
        const nextForms: Record<string, FormState> = {};
        const nextSaved: Record<string, boolean> = {};
        const nextPhoto: Record<string, boolean> = {};
        snap.docs.forEach((item) => {
          const data = item.data() as Record<string, unknown>;
          const def = DOCS.find((d) => docSlug(d.type) === item.id || d.key === item.id);
          if (!def) return;
          const values: Record<string, string> = {};
          Object.entries(data).forEach(([k, v]) => {
            if (!RECORD_META_KEYS.has(k) && (typeof v === 'string' || typeof v === 'number')) values[k] = String(v);
          });
          if (def.key === 'registration' && values.unit?.trim().toLowerCase() === 'trailer') setReplacementTruckPhotoNeeded(true);
          nextForms[def.key] = { status: normalizeDocStatus(data.status), values };
          nextSaved[def.key] = true;
          const attachment = data.attachment as { url?: unknown } | undefined;
          if (typeof attachment?.url === 'string' && attachment.url.startsWith('https://')) nextPhoto[def.key] = true;
        });
        // Records saved this session win over the server snapshot.
        setForms((prev) => ({ ...nextForms, ...prev }));
        setSaved((prev) => ({ ...nextSaved, ...prev }));
        setPhotoOnFile((prev) => ({ ...nextPhoto, ...prev }));
        setLoadError(false);
      } catch (e) {
        console.log('[documents] wallet load failed', e instanceof Error ? e.message : e);
        if (alive) setLoadError(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [uid]);
  const [busy, setBusy] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const activeDoc = useMemo(() => DOCS.find((d) => d.key === openKey) ?? null, [openKey]);

  // Rehydrate the saved truck profile so MPG/spec data reloads on return.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const truck = await loadDriverTruckProfile();
        if (!alive || !truck) return;
        const values: Record<string, string> = {};
        let status: DocStatus = 'Active';
        Object.entries(truck).forEach(([k, v]) => {
          if (k === 'status' && typeof v === 'string') {
            status = (STATUS_OPTIONS as string[]).includes(v) ? (v as DocStatus) : 'Active';
          } else if (k !== 'updatedAt' && (typeof v === 'string' || typeof v === 'number')) {
            values[k] = String(v);
          }
        });
        setForms((prev) => ({ ...prev, 'truck-profile': { status, values } }));
        setSaved((prev) => ({ ...prev, 'truck-profile': true }));
      } catch (e) {
        console.log('[documents] truck profile load failed', e);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadDriverTruckProfile]);

  const formFor = (doc: DocDef): FormState =>
    forms[doc.key] ?? { status: doc.defaultStatus, values: {} };

  const trailerDeclared = (values: Record<string, string>) =>
    Boolean(photoOnFile['trailer-documents'] || ['trailerVin', 'trailerPlate', 'registrationState', 'registrationType', 'registrationExpiration'].some(key => values[key]?.trim()));

  const statusFor = (doc: DocDef): DocStatus => {
    if (doc.key === 'truck-profile') return forms[doc.key]?.status ?? 'Optional';
    if (doc.key === 'trailer-documents') {
      const values = formFor(doc).values;
      if (!trailerDeclared(values)) return 'Optional';
      if (formFor(doc).status === 'Expired') return 'Expired';
      const required = ['trailerVin', 'trailerPlate', 'registrationState', ...(values.registrationType === 'Permanent' ? [] : ['registrationExpiration'])];
      if (!saved[doc.key] || !photoOnFile[doc.key] || required.some(key => !values[key]?.trim())) return 'Needed';
      return approval.snapshot?.isApproved ? 'Approved' : 'Pending';
    }
    if (doc.defaultStatus === 'Optional') return 'Optional';
    if (doc.key === 'registration' && (formFor(doc).values.unit?.trim().toLowerCase() === 'trailer' || replacementTruckPhotoNeeded)) return 'Needed';
    if (approval.snapshot?.isApproved) return 'Approved';
    const values = formFor(doc).values;
    const requiredFields: Record<string, string[]> = {
      business: ['companyLegalName', 'ownerOperatorName', 'einLast4', 'w9Status'],
      cdl: ['licenseNumber', 'state', 'expirationDate'],
      insurance: ['provider', 'policyNumber', 'expirationDate'],
      'operating-authority': ['dotNumber', 'authorityStatus'],
      registration: ['plateNumber', 'state', 'vin', 'expirationDate'],
    };
    const expiration = values.expirationDate;
    if (expiration) {
      const parsed = new Date(expiration);
      if (!Number.isNaN(parsed.getTime()) && parsed.getTime() < new Date().setHours(0, 0, 0, 0)) return 'Expired';
    }
    if (!saved[doc.key] || (requiredFields[doc.key] ?? []).some((key) => !values[key]?.trim())) return 'Needed';
    if (PHOTO_REQUIRED.has(doc.key) && !photoOnFile[doc.key]) return 'Needed';
    return 'Pending';
  };

  const setField = (docKey: string, fieldKey: string, value: string) => {
    setForms((prev) => {
      const current = prev[docKey] ?? { status: DOCS.find((d) => d.key === docKey)?.defaultStatus ?? 'Needed', values: {} };
      const values = { ...current.values, [fieldKey]: value };
      if (docKey === 'trailer-documents' && fieldKey === 'registrationType' && value === 'Permanent') values.registrationExpiration = '';
      return { ...prev, [docKey]: { ...current, values } };
    });
  };

  const handleSave = async (doc: DocDef) => {
    const form = formFor(doc);
    if (doc.key === 'registration' && (replacementTruckPhotoNeeded || form.values.unit?.trim().toLowerCase() === 'trailer')) {
      Alert.alert(t('Truck registration required'), t('Select Truck and upload its registration photo. Save trailer registration separately in Trailer Documents.'));
      return;
    }
    const values = { ...form.values };
    if (doc.key === 'registration') values.unit = 'Truck';
    const isTrailer = doc.key === 'trailer-documents';
    if (isTrailer && values.registrationType === 'Permanent') values.registrationExpiration = '';
    setSaving(true);
    try {
      const ok = await saveDriverDocumentMeta(doc.type, {
        ...values,
        status: doc.defaultStatus === 'Optional' && !(isTrailer && trailerDeclared(values)) ? 'optional' : 'pending',
        ...(isTrailer && values.registrationType === 'Permanent' ? { expiresAtIso: null } : {}),
      });
      if (ok) {
        // Truck specs + MPG baseline persist to the driver profile so live
        // ROI / fuel-cost-per-load analytics read from the driver's own truck.
        if (doc.key === 'truck-profile') {
          await saveDriverTruckProfile({ status: 'Active', ...form.values });
        }
        // Business / Operating Authority identity follows the logged-in driver
        // across the app (Dashboard, Profile, identity cards).
        if (doc.key === 'business') {
          const companyName = (form.values.companyLegalName ?? form.values.dba ?? '').trim();
          const ownerName = (form.values.ownerOperatorName ?? '').trim();
          const identityPatch: Record<string, string> = {};
          if (companyName) identityPatch.companyName = companyName;
          if (ownerName) identityPatch.displayName = ownerName;
          if (Object.keys(identityPatch).length > 0) {
            await updateProfile(identityPatch);
          }
        }
        setSaved((prev) => ({ ...prev, [doc.key]: true }));
        await approval.run();
        Alert.alert(t("Saved"), `${doc.type} details saved. The approval status will update after document review.`);
      } else {
        Alert.alert(t("Sign in required"), t("Please sign in to save document details."));
      }
    } catch (e) {
      Alert.alert(t("Save failed"), e instanceof Error ? e.message : t("Could not save document details."));
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (doc: DocDef) => {
    setBusy(doc.key);
    try {
      const result = await uploadDriverDocument(doc.type);
      if (result) {
        setSaved((prev) => ({ ...prev, [doc.key]: true }));
        setPhotoOnFile((prev) => ({ ...prev, [doc.key]: true }));
        if (doc.key === 'registration') setReplacementTruckPhotoNeeded(false);
        await approval.run();
        Alert.alert(t("Uploaded"), `${doc.type} photo synced to your secure wallet and sent for approval review.`);
      }
    } catch (e) {
      Alert.alert(t("Upload failed"), e instanceof Error ? e.message : t("Could not upload document."));
    } finally {
      setBusy(null);
    }
  };

  if (activeDoc) {
    const form = formFor(activeDoc);
    const Icon = activeDoc.icon;
    return (
      <Screen>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <ScrollView
            contentContainerStyle={[styles.content, styles.centered, { paddingBottom: 160 }]}
            keyboardShouldPersistTaps="handled"
          >
            <Pressable
              onPress={() => setOpenKey(null)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}
              hitSlop={10}
            >
              <ChevronLeft color={palette.cyan} size={20} />
              <Text style={{ color: palette.cyan, fontSize: 13, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' }}>
                Document Wallet
              </Text>
            </Pressable>

            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: palette.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon color={palette.cyan} size={24} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: appearanceMode === "tactical" ? palette.white : palette.ink, fontWeight: '900', fontSize: 20, letterSpacing: -0.3 }}>{activeDoc.type}</Text>
                  <Text style={styles.muted}>{activeDoc.hint}</Text>
                </View>
              </View>
            </Card>

            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={fieldLabelStyle}>Document status</Text>
                  <Text style={styles.muted}>Status updates from saved details, the uploaded document, and the approval review.</Text>
                </View>
                <Pill label={statusFor(activeDoc)} color={STATUS_COLOR[statusFor(activeDoc)]} />
              </View>
            </Card>

            <Card>
              <View style={{ gap: 18 }}>
                {activeDoc.key === 'registration' && (replacementTruckPhotoNeeded || form.values.unit?.trim().toLowerCase() === 'trailer') ? (
                  <Text style={styles.muted}>Select Truck and upload its registration photo. Save trailer registration separately in Trailer Documents.</Text>
                ) : null}
                {activeDoc.key === 'trailer-documents' && form.values.registrationType === 'Permanent' ? (
                  <Text style={styles.muted}>No expiration date required. HQ must confirm permanent registration from the uploaded document.</Text>
                ) : null}
                {activeDoc.fields.filter(field => !(activeDoc.key === 'trailer-documents' && field.key === 'registrationExpiration' && form.values.registrationType === 'Permanent')).map((field) => (
                  <View key={field.key} style={{ gap: 8 }}>
                    <Text style={fieldLabelStyle}>{field.label}</Text>
                    {field.type === 'select' && field.options ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {field.options.map((opt) => {
                          const selected = (form.values[field.key] ?? (activeDoc.key === 'trailer-documents' && field.key === 'registrationType' ? 'Standard' : undefined)) === opt;
                          return (
                            <Pressable
                              key={opt}
                              onPress={() => setField(activeDoc.key, field.key, opt)}
                              style={{
                                paddingHorizontal: 14,
                                paddingVertical: 10,
                                borderRadius: 12,
                                borderWidth: 1,
                                borderColor: selected ? palette.cyan : palette.hairline,
                                backgroundColor: selected ? legacyColor(appearanceMode, 'rgba(34,211,238,0.16)') : palette.cloud,
                              }}
                            >
                              <Text style={{ color: selected ? (appearanceMode === "tactical" ? palette.white : palette.ink) : palette.muted, fontSize: 14, fontWeight: '800' }}>{opt}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : (
                      <TextInput
                        value={form.values[field.key] ?? ''}
                        onChangeText={(t) => setField(activeDoc.key, field.key, t)}
                        placeholder={field.type === 'date' ? t("MM/DD/YYYY") : field.placeholder ? t(field.placeholder) : undefined}
                        placeholderTextColor={palette.muted}
                        keyboardType={field.keyboardType ?? 'default'}
                        autoCapitalize={field.key === 'notes' ? 'sentences' : 'characters'}
                        style={inputStyle}
                      />
                    )}
                  </View>
                ))}
              </View>
            </Card>

            <ActionButton
              label={saving ? 'Saving…' : 'Save document'}
              icon={CheckCircle2}
              tone="blue"
              onPress={() => { if (!saving) handleSave(activeDoc); }}
            />

            <View style={{ height: 1, backgroundColor: palette.hairline, marginVertical: 4 }} />
            <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
              {PHOTO_REQUIRED.has(activeDoc.key) || (activeDoc.key === 'trailer-documents' && trailerDeclared(form.values))
                ? 'Required for approval — upload a photo of the real document. Typed fields alone cannot approve a driver.'
                : 'Optional — attach a scan or photo of this document'}
            </Text>
            <ActionButton
              label={busy === activeDoc.key ? 'Uploading…' : 'Upload / Replace Document'}
              icon={FileUp}
              tone="black"
              onPress={() => { if (busy !== activeDoc.key) handleUpload(activeDoc); }}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, styles.centered, { paddingBottom: 140 }]}>
        <SectionTitle title="Secure Document Wallet" action="Roadside access" />
        {loadError ? (
          <Card>
            <Text style={{ color: palette.yellow, fontSize: 13, fontWeight: '800' }}>
              Your saved documents could not be loaded right now. Statuses below may not reflect what is on file.
            </Text>
          </Card>
        ) : null}
        {DOCS.map((doc) => {
          const form = forms[doc.key];
          const status = statusFor(doc);
          const isSaved = saved[doc.key];
          const Icon = doc.icon;
          return (
            <Card key={doc.key}>
              <Pressable
                onPress={() => setOpenKey(doc.key)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}
              >
                <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: palette.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
                  {isSaved ? <CheckCircle2 color={palette.green} /> : <Icon color={palette.cyan} size={24} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: appearanceMode === "tactical" ? palette.white : palette.ink, fontWeight: '900', fontSize: 18, letterSpacing: -0.2 }}>{doc.type}</Text>
                  <Text style={styles.muted}>
                    {photoOnFile[doc.key]
                      ? 'Saved · photo on file'
                      : isSaved
                        ? (PHOTO_REQUIRED.has(doc.key) || (doc.key === 'trailer-documents' && trailerDeclared(formFor(doc).values))) ? 'Saved · photo needed' : 'Saved to driver profile'
                        : doc.hint}
                  </Text>
                </View>
                <Pill label={status} color={STATUS_COLOR[status]} />
                <ChevronRight color={palette.muted} size={18} />
              </Pressable>
            </Card>
          );
        })}
      </ScrollView>
    </Screen>
  );
}

const fieldLabelStyleVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  color: palette.chromeMuted,
  fontSize: 11,
  fontWeight: '900' as const,
  letterSpacing: 1,
  textTransform: 'uppercase' as const,
}; });

const inputStyleVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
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
