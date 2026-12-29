import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocsFromServer,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  runTransaction,
  type Unsubscribe,
  type Transaction,
  type DocumentReference,
  type DocumentData,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import {
  captureOperationalImage,
  collectCaptureMeta,
  uploadOperationalAttachment,
  uploadSignatureAttachment,
  type CaptureMeta,
  type OperationalAttachment,
} from '@/services/operationalUpload';
import type { DamageCategory, DamageSeverity, EvidencePhase } from '@/utils/evidence';
import { manifestVehicles } from '@/utils/vehicleVin';
import { assertInspectionTarget, assertDiscardTarget, isInspectionClosed, removePhotoIndex, sameDamageGroup, ADDITIONAL_PHOTO_SLOT, groupDamage, type InspectionPhase } from '@/utils/inspectionEvidence';
import { evidenceCaseCounts } from '@/services/evidenceCompletion';

/**
 * VelozLoads Driver — Vehicle Evidence & Chain-of-Custody persistence.
 *
 * One hook owns the full evidence lifecycle for a single shipment:
 *   - live camera capture (GPS + device + driver/shipment/vehicle stamped)
 *   - structured damage documentation
 *   - dealer / customer signatures
 *   - immutable chain-of-custody event log
 *   - automatic fan-out to the existing HQ Vehicle Evidence Center
 *   - claims-package assembly on completion
 *
 * The driver app is the *source* of evidence; HQ consumes it. We never build a
 * parallel HQ surface here — we write into HQ-consumable collections:
 *   shipments/{id}/evidence       (condition photos)
 *   shipments/{id}/damage         (structured damage)
 *   shipments/{id}/signatures     (dealer/customer)
 *   shipments/{id}/custody        (chain-of-custody log)
 *   vehicleEvidence/{shipmentId}  (HQ Vehicle Evidence Center case mirror)
 *   claimsPackages/{shipmentId}   (assembled claim record)
 */

export type EvidenceRecord = {
  id: string;
  phase: EvidencePhase;
  slot: string;
  vehicleVin?: string | null;
  notes?: string | null;
  attachment: OperationalAttachment;
  meta?: CaptureMeta | null;
  driverId?: string;
  createdAt?: unknown;
};

export type DamageRecord = {
  id: string;
  phase: EvidencePhase;
  category: DamageCategory;
  severity: DamageSeverity;
  notes?: string | null;
  vehicleVin?: string | null;
  damageGroupId?: string;
  photos: OperationalAttachment[];
  meta?: CaptureMeta | null;
  driverId?: string;
  createdAt?: unknown;
};

export type SignatureRecord = {
  id: string;
  type: 'dealer' | 'customer';
  signerName: string;
  paths: string[];
  width: number;
  height: number;
  /** Firebase Storage download URL for the rasterized/vector signature image. */
  downloadURL?: string | null;
  storagePath?: string | null;
  meta?: CaptureMeta | null;
  driverId?: string;
  createdAt?: unknown;
};

export type CustodyEventKind =
  | 'photo_discarded'
  | 'photo_captured'
  | 'vin_verified'
  | 'damage_logged'
  | 'odometer_recorded'
  | 'signature_captured'
  | 'pickup_complete'
  | 'transit_evidence'
  | 'delivery_complete'
  | 'pod_confirmed'
  | 'claims_package';

export type CustodyEvent = {
  id: string;
  kind: CustodyEventKind;
  title: string;
  detail?: string | null;
  meta?: CaptureMeta | null;
  driverId?: string;
  createdAt?: unknown;
};


/** Prepare an auditable draft-photo discard. Reads must happen before any transaction writes. */
function discardPaths(record: Record<string, unknown>, kind: 'evidence' | 'damage'): string[] {
  if (kind === 'damage' && (!Array.isArray(record.photos) || record.photos.length !== 1))
    throw new Error('Contact dispatch to correct a legacy multi-photo damage record.');
  const shots = kind === 'damage' ? record.photos as Record<string, unknown>[] : [record.attachment as Record<string, unknown>];
  return Array.from(new Set([record.storagePath, ...shots.map(shot => shot?.storagePath)]
    .filter((path): path is string => typeof path === 'string' && !!path)));
}
function stageDiscard(tx: Transaction, shipRef: DocumentReference<DocumentData>,
  target: DocumentReference<DocumentData>, record: Record<string, unknown>,
  shipment: Record<string, unknown>, kind: 'evidence' | 'damage', phase: InspectionPhase,
  uid: string, replacement?: { storagePath: string; downloadURL: string; slot: string; vehicleVin: string | null }) {
  assertDiscardTarget(shipment, record, uid, phase);
  const paths = discardPaths(record, kind);
  const kept = removePhotoIndex(shipment.evidenceIndex, phase, paths);
  if (replacement) kept.push({ ...replacement, type: 'photo', phase, driverId: uid, createdAt: new Date().toISOString() });
  if (replacement || kept.length !== (Array.isArray(shipment.evidenceIndex) ? shipment.evidenceIndex.length : 0))
    tx.update(shipRef, { evidenceIndex: kept, updatedAt: serverTimestamp() });
  tx.delete(target);
  const custodyRef = doc(collection(shipRef, 'custody'));
  tx.set(custodyRef, { kind: 'photo_discarded', title: replacement ? 'Draft photo retaken' : 'Bad draft photo removed',
    detail: 'Driver rejected image before inspection submission', shipmentId: shipRef.id,
    driverId: uid, phase, vehicleVin: record.vehicleVin ?? null, discardedRecordId: target.id,
    discardedStoragePaths: paths, replacementStoragePath: replacement?.storagePath ?? null,
    createdAt: serverTimestamp() });
}

export type EvidenceStatus = 'idle' | 'loading' | 'ready';

/** Live evidence + chain-of-custody for one shipment. */
export function useShipmentEvidence(shipmentId: string | undefined, loadNumber?: string | null): {
  evidence: EvidenceRecord[];
  damage: DamageRecord[];
  signatures: Partial<Record<'dealer' | 'customer', SignatureRecord>>;
  custody: CustodyEvent[];
  odometer: { pickup?: number; delivery?: number };
  status: EvidenceStatus;
  capturePhoto: (phase: EvidencePhase, slot: string, vehicleVin?: string | null, replaceId?: string) => Promise<EvidenceRecord | null>;
  captureAdditionalPhoto: (phase: InspectionPhase, vehicleVin: string | null, notes: string, replaceId?: string) => Promise<EvidenceRecord | null>;
  addDamage: (input: {
    phase: EvidencePhase;
    category: DamageCategory;
    severity: DamageSeverity;
    notes?: string;
    vehicleVin?: string | null;
    damageGroupId?: string;
    damageAnchorId?: string;
    replaceId?: string;
  }) => Promise<DamageRecord | null>;
  saveSignature: (input: {
    type: 'dealer' | 'customer';
    signerName: string;
    paths: string[];
    width: number;
    height: number;
    /** Standalone SVG markup of the signature, always provided as the reliable fallback. */
    svgMarkup: string;
    /** Optional rasterized PNG file URI (react-native-view-shot). */
    pngUri?: string | null;
  }) => Promise<SignatureRecord | null>;
  saveOdometer: (phase: 'pickup' | 'delivery', value: number) => Promise<void>;
  deleteEvidence: (recordId: string, phase: InspectionPhase) => Promise<void>;
  deleteDamage: (recordId: string, phase: InspectionPhase) => Promise<void>;
  logCustody: (kind: CustodyEventKind, title: string, detail?: string) => Promise<void>;
  completePhase: (phase: 'pickup' | 'delivery', summary: Record<string, unknown>) => Promise<void>;
  generateClaimsPackage: () => Promise<void>;
} {
  const { user, profile } = useAuth();
  const [evidence, setEvidence] = useState<EvidenceRecord[]>([]);
  const [damage, setDamage] = useState<DamageRecord[]>([]);
  const [signatures, setSignatures] = useState<Partial<Record<'dealer' | 'customer', SignatureRecord>>>({});
  const [custody, setCustody] = useState<CustodyEvent[]>([]);
  const [odometer, setOdometer] = useState<{ pickup?: number; delivery?: number }>({});
  const [status, setStatus] = useState<EvidenceStatus>('idle');

  useEffect(() => {
    if (!user || !shipmentId) {
      setEvidence([]);
      setDamage([]);
      setSignatures({});
      setCustody([]);
      setOdometer({});
      setStatus('idle');
      return;
    }
    setStatus('loading');
    const db = getFirebaseFirestore();
    const unsubs: Unsubscribe[] = [];
    const safe = (label: string, fn: () => Unsubscribe) => {
      try {
        unsubs.push(fn());
      } catch (e) {
        console.log(`[evidence] ${label} listener failed`, e);
      }
    };

    safe('evidence', () =>
      onSnapshot(
        query(collection(db, 'shipments', shipmentId, 'evidence'), orderBy('createdAt', 'desc')),
        (snap) => {
          setEvidence(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EvidenceRecord, 'id'>) })));
          setStatus('ready');
        },
        (err) => {
          console.log('[evidence] evidence err', err);
          setStatus('ready');
        },
      ),
    );

    safe('damage', () =>
      onSnapshot(
        query(collection(db, 'shipments', shipmentId, 'damage'), orderBy('createdAt', 'desc')),
        (snap) => setDamage(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DamageRecord, 'id'>) }))),
        (err) => console.log('[evidence] damage err', err),
      ),
    );

    safe('signatures', () =>
      onSnapshot(
        collection(db, 'shipments', shipmentId, 'signatures'),
        (snap) => {
          const next: Partial<Record<'dealer' | 'customer', SignatureRecord>> = {};
          snap.docs.forEach((d) => {
            const data = { id: d.id, ...(d.data() as Omit<SignatureRecord, 'id'>) };
            if (data.type === 'dealer' || data.type === 'customer') next[data.type] = data;
          });
          setSignatures(next);
        },
        (err) => console.log('[evidence] signatures err', err),
      ),
    );

    safe('custody', () =>
      onSnapshot(
        query(collection(db, 'shipments', shipmentId, 'custody'), orderBy('createdAt', 'desc')),
        (snap) => setCustody(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustodyEvent, 'id'>) }))),
        (err) => console.log('[evidence] custody err', err),
      ),
    );

    safe('case', () =>
      onSnapshot(
        doc(db, 'vehicleEvidence', shipmentId),
        (snap) => {
          const data = snap.data() as { odometerPickup?: number; odometerDelivery?: number } | undefined;
          if (data) setOdometer({ pickup: data.odometerPickup, delivery: data.odometerDelivery });
        },
        (err) => console.log('[evidence] case err', err),
      ),
    );

    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [user, shipmentId]);

  /** Merge-update the HQ Vehicle Evidence Center case mirror. */
  const mirrorCase = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!user || !shipmentId) return;
      const db = getFirebaseFirestore();
      await setDoc(
        doc(db, 'vehicleEvidence', shipmentId),
        {
          shipmentId,
          driverId: user.uid,
          companyId: profile?.companyId ?? null,
          source: 'driver-app',
          updatedAt: serverTimestamp(),
          ...patch,
        },
        { merge: true },
      );
    },
    [user, shipmentId, profile?.companyId],
  );

  const logCustody = useCallback(
    async (kind: CustodyEventKind, title: string, detail?: string) => {
      if (!user || !shipmentId) return;
      const db = getFirebaseFirestore();
      const meta = await collectCaptureMeta();
      try {
        await addDoc(collection(db, 'shipments', shipmentId, 'custody'), {
          kind,
          title,
          detail: detail ?? null,
          meta,
          driverId: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch (e) {
        console.log('[evidence] custody write failed', e);
      }
    },
    [user, shipmentId],
  );

  /**
   * Append a backward-compatible evidence summary to the shipment doc itself so
   * HQ surfaces that read `shipments/{id}` (without opening subcollections) still
   * see every artifact. Array entries use a client ISO timestamp because
   * serverTimestamp() is not permitted inside arrayUnion payloads.
   */
  const indexEvidenceOnShipment = useCallback(
    async (entry: {
      type: 'photo' | 'signature' | 'document';
      phase: string;
      slot?: string;
      vehicleVin?: string | null;
      storagePath: string;
      downloadURL: string;
    }) => {
      if (!shipmentId) return;
      const db = getFirebaseFirestore();
      try {
        await setDoc(
          doc(db, 'shipments', shipmentId),
          {
            evidenceIndex: arrayUnion({
              ...entry,
              slot: entry.slot ?? null,
              driverId: user?.uid ?? null,
              createdAt: new Date().toISOString(),
            }),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      } catch (e) {
        console.log('[evidence] shipment index write failed', { shipmentId, ...entry, error: e });
      }
    },
    [shipmentId, user?.uid],
  );

  const capturePhoto = useCallback(
    async (phase: EvidencePhase, slot: string, vehicleVin?: string | null, replaceId?: string): Promise<EvidenceRecord | null> => {
      if (!user || !shipmentId) return null;
      if (replaceId && phase === 'transit') throw new Error('Select pickup or delivery.');
      const db = getFirebaseFirestore();
      const shipRef = doc(db, 'shipments', shipmentId);
      const validateDraft = (shipment: Record<string, unknown> | undefined) => {
        if (!shipment || shipment.driverId !== user.uid) throw new Error('This inspection is not assigned to your account.');
        if (phase !== 'transit' && isInspectionClosed(shipment, phase)) throw new Error('This inspection is already complete.');
      };
      validateDraft((await getDoc(shipRef)).data());
      const outcome = await captureOperationalImage();
      if (outcome.status === 'denied') throw new Error(outcome.message);
      if (outcome.status !== 'captured') return null;
      const asset = outcome.asset;
      const meta = await collectCaptureMeta();
      const ref = doc(collection(db, 'shipments', shipmentId, 'evidence'));
      let attachment: OperationalAttachment;
      try {
        attachment = await uploadOperationalAttachment(asset, {
          kind: 'evidence',
          driverId: user.uid,
          shipmentId,
          phase,
          slot,
          captureId: ref.id,
        });
      } catch (e) {
        const code = (e as { code?: string })?.code ?? 'unknown';
        const msg = e instanceof Error ? e.message : 'Upload failed.';
        console.log('[evidence] photo upload failed', { shipmentId, phase, type: 'photo', slot, code, msg });
        throw new Error(`Photo upload failed (${code}). ${msg}`);
      }
      const record = {
        shipmentId,
        loadNumber: loadNumber ?? shipmentId,
        driverId: user.uid,
        phase,
        type: 'photo',
        slot,
        vehicleVin: vehicleVin ?? null,
        attachment,
        storagePath: attachment.storagePath,
        downloadURL: attachment.url,
        status: 'uploaded',
        meta,
        createdAt: serverTimestamp(),
      };
      if (replaceId && phase !== 'transit') {
        const oldRef = doc(db, 'shipments', shipmentId, 'evidence', replaceId);
        await runTransaction(db, async tx => {
          const shipment = (await tx.get(shipRef)).data();
          const old = (await tx.get(oldRef)).data();
          assertDiscardTarget(shipment, old, user.uid, phase);
          if (!old || !shipment || old.slot !== slot || (old.vehicleVin ?? null) !== (vehicleVin ?? null)) throw new Error('The original photo no longer matches this inspection.');
          stageDiscard(tx, shipRef, oldRef, old, shipment, 'evidence', phase, user.uid, { slot, vehicleVin: vehicleVin ?? null, storagePath: attachment.storagePath, downloadURL: attachment.url });
          tx.set(ref, record);
        });
      } else {
        await runTransaction(db, async tx => {
          validateDraft((await tx.get(shipRef)).data());
          tx.set(ref, record);
        });
        await indexEvidenceOnShipment({ type: 'photo', phase, slot, vehicleVin: vehicleVin ?? null, storagePath: attachment.storagePath, downloadURL: attachment.url });
      }
      await mirrorCase({ lastEvidenceSlot: slot, lastEvidencePhase: phase }).catch(e => console.log('[evidence] mirror failed', e));
      await logCustody('photo_captured', `${phase} photo \u2022 ${slot}`, meta.gps ? `GPS ${meta.gps.lat.toFixed(4)}, ${meta.gps.lng.toFixed(4)}` : 'No GPS fix');
      return { id: ref.id, phase, slot, vehicleVin: vehicleVin ?? null, attachment, meta, driverId: user.uid };
    },
    [user, shipmentId, loadNumber, mirrorCase, logCustody, indexEvidenceOnShipment],
  );

  // Validate against the live shipment, never only a cached screen. The
  // transaction rechecks completion after the camera/upload has finished.
  const captureInspection = useCallback(async (phase: InspectionPhase, vehicleVin: string | null, slot: string) => {
    if (!user || !shipmentId) return null;
    const db = getFirebaseFirestore();
    const shipRef = doc(db, 'shipments', shipmentId);
    const validate = (data: Record<string, unknown> | undefined) => {
      assertInspectionTarget(data, phase, vehicleVin, manifestVehicles(data).map(v => v.vin), user.uid);
    };
    validate((await getDoc(shipRef)).data());
    const outcome = await captureOperationalImage({ allowLibraryFallback: false });
    if (outcome.status === 'denied') throw new Error(outcome.message);
    if (outcome.status !== 'captured') return null;
    const capturedAt = new Date().toISOString();
    const meta = { ...(await collectCaptureMeta()), capturedAt };
    const captureId = doc(collection(db, 'shipments', shipmentId, 'evidence')).id;
    const attachment = await uploadOperationalAttachment(outcome.asset, {
      kind: 'evidence', driverId: user.uid, shipmentId, phase, slot, captureId,
    });
    return { db, shipRef, validate, meta, attachment, captureId };
  }, [user, shipmentId]);

  const captureAdditionalPhoto = useCallback(async (phase: InspectionPhase, vehicleVin: string | null, notes: string, replaceId?: string): Promise<EvidenceRecord | null> => {
    if (!user || !shipmentId) return null;
    const slot = ADDITIONAL_PHOTO_SLOT;
    const captured = await captureInspection(phase, vehicleVin, slot);
    if (!captured) return null;
    const { db, shipRef, validate, meta, attachment, captureId } = captured;
    const ref = doc(db, 'shipments', shipmentId, 'evidence', captureId);
    const custodyRef = doc(collection(db, 'shipments', shipmentId, 'custody'));
    const record = { shipmentId, loadNumber: loadNumber ?? shipmentId, phase, slot,
      type: 'photo', vehicleVin, notes: notes.trim().slice(0, 500) || null,
      attachment, storagePath: attachment.storagePath, downloadURL: attachment.url,
      status: 'uploaded', meta, driverId: user.uid, createdAt: serverTimestamp() };
    await runTransaction(db, async tx => {
      const shipment = (await tx.get(shipRef)).data();
      validate(shipment);
      if (replaceId) {
        const oldRef = doc(db, 'shipments', shipmentId, 'evidence', replaceId);
        const old = (await tx.get(oldRef)).data();
        assertDiscardTarget(shipment, old, user.uid, phase);
        if (!old || !shipment || old.slot !== slot || (old.vehicleVin ?? null) !== vehicleVin) throw new Error('The original photo no longer matches this inspection.');
        stageDiscard(tx, shipRef, oldRef, old, shipment, 'evidence', phase, user.uid, { slot, vehicleVin, storagePath: attachment.storagePath, downloadURL: attachment.url });
      }
      tx.set(ref, record);
      tx.set(custodyRef, { kind: 'photo_captured', title: 'Additional inspection photo',
        detail: record.notes, shipmentId, phase, vehicleVin, driverId: user.uid,
        storagePath: attachment.storagePath, downloadURL: attachment.url, meta, createdAt: serverTimestamp() });
    });
    if (!replaceId) await indexEvidenceOnShipment({ type: 'photo', phase, slot, vehicleVin, storagePath: attachment.storagePath, downloadURL: attachment.url });
    await mirrorCase({ lastEvidenceSlot: slot, lastEvidencePhase: phase }).catch(e => console.log('[evidence] mirror failed', e));
    return { id: ref.id, ...record };
  }, [user, shipmentId, loadNumber, captureInspection, mirrorCase, indexEvidenceOnShipment]);

  const addDamage = useCallback(async (input: {
    phase: EvidencePhase; category: DamageCategory; severity: DamageSeverity;
    notes?: string; vehicleVin?: string | null; damageGroupId?: string; damageAnchorId?: string; replaceId?: string;
  }): Promise<DamageRecord | null> => {
    if (!user || !shipmentId) return null;
    if (input.phase === 'transit') throw new Error('Select pickup or delivery.');
    const phase = input.phase;
    const vehicleVin = input.vehicleVin ?? null;
    const slot = `damage-${input.category}`;
    const captured = await captureInspection(phase, vehicleVin, slot);
    if (!captured) return null;
    const { db, shipRef, validate, meta, attachment, captureId } = captured;
    const ref = doc(db, 'shipments', shipmentId, 'damage', captureId);
    const custodyRef = doc(collection(db, 'shipments', shipmentId, 'custody'));
    const damageGroupId = input.damageGroupId ?? ref.id;
    const record = { shipmentId, loadNumber: loadNumber ?? shipmentId, driverId: user.uid,
      phase, type: 'photo', category: input.category, severity: input.severity,
      notes: input.notes?.trim().slice(0, 500) || null, vehicleVin, damageGroupId,
      photos: [attachment], storagePath: attachment.storagePath, downloadURL: attachment.url,
      status: 'uploaded', meta, createdAt: serverTimestamp() };
    await runTransaction(db, async tx => {
      const shipment = (await tx.get(shipRef)).data();
      validate(shipment);
      if (input.damageGroupId) {
        const anchorId = input.damageAnchorId ?? input.damageGroupId;
        const anchor = (await tx.get(doc(db, 'shipments', shipmentId, 'damage', anchorId))).data();
        if (!sameDamageGroup(anchor, anchorId, input.damageGroupId, phase, vehicleVin, user.uid, input.category, input.severity)) throw new Error('Damage report no longer matches this inspection.');
      }
      if (input.replaceId) {
        const oldRef = doc(db, 'shipments', shipmentId, 'damage', input.replaceId);
        const old = (await tx.get(oldRef)).data();
        assertDiscardTarget(shipment, old, user.uid, phase);
        if (!old || !shipment || !sameDamageGroup(old, input.replaceId, damageGroupId, phase, vehicleVin, user.uid, input.category, input.severity)) throw new Error('The original damage photo no longer matches this report.');
        stageDiscard(tx, shipRef, oldRef, old, shipment, 'damage', phase, user.uid, { slot, vehicleVin, storagePath: attachment.storagePath, downloadURL: attachment.url });
      }
      tx.set(ref, record);
      tx.set(custodyRef, { kind: 'damage_logged', title: `Damage • ${input.category} (${input.severity})`,
        detail: record.notes, shipmentId, phase, vehicleVin, damageGroupId, driverId: user.uid,
        storagePath: attachment.storagePath, downloadURL: attachment.url, meta, createdAt: serverTimestamp() });
    });
    if (!input.replaceId) await indexEvidenceOnShipment({ type: 'photo', phase, slot, vehicleVin, storagePath: attachment.storagePath, downloadURL: attachment.url });
    await mirrorCase({ hasDamage: true }).catch(e => console.log('[evidence] mirror failed', e));
    if (input.severity === 'severe' && !input.damageGroupId) {
      try {
        await addDoc(collection(db, 'alerts'), {
          driverId: user.uid, companyId: profile?.companyId ?? null, shipmentId,
          kind: 'compliance', title: `Severe damage • ${input.category}`,
          body: `${phase} inspection logged severe ${input.category} damage.${record.notes ? ' ' + record.notes : ''}`,
          severity: 'critical', createdAt: serverTimestamp(),
        });
      } catch (e) { console.log('[evidence] damage alert fanout failed', e); }
    }
    return { id: ref.id, ...record };
  }, [user, shipmentId, loadNumber, captureInspection, mirrorCase, profile?.companyId, indexEvidenceOnShipment]);

  const saveSignature = useCallback(
    async (input: {
      type: 'dealer' | 'customer';
      signerName: string;
      paths: string[];
      width: number;
      height: number;
      svgMarkup: string;
      pngUri?: string | null;
    }): Promise<SignatureRecord | null> => {
      if (!user || !shipmentId) return null;
      const phase: 'pickup' | 'delivery' = input.type === 'dealer' ? 'pickup' : 'delivery';
      const meta = await collectCaptureMeta();
      // Upload the signature image first; never write the record without a URL.
      let attachment: OperationalAttachment;
      try {
        attachment = await uploadSignatureAttachment({
          driverId: user.uid,
          shipmentId,
          phase,
          signer: input.type,
          pngUri: input.pngUri,
          svgMarkup: input.svgMarkup,
        });
      } catch (e) {
        const code = (e as { code?: string })?.code ?? 'unknown';
        const msg = e instanceof Error ? e.message : 'Upload failed.';
        console.log('[evidence] signature upload failed', { shipmentId, phase, type: 'signature', code, msg });
        throw new Error(`Signature upload failed (${code}). ${msg}`);
      }
      const db = getFirebaseFirestore();
      const record = {
        shipmentId,
        loadNumber: loadNumber ?? shipmentId,
        driverId: user.uid,
        phase,
        type: input.type,
        signerName: input.signerName,
        paths: input.paths,
        width: input.width,
        height: input.height,
        attachment,
        storagePath: attachment.storagePath,
        downloadURL: attachment.url,
        status: 'uploaded',
        meta,
        createdAt: serverTimestamp(),
      };
      // Commit the active signature and its append-only custody record together.
      // Every re-sign retains the previous image through its original custody entry.
      const custodyRef = doc(collection(db, 'shipments', shipmentId, 'custody'));
      const batch = writeBatch(db);
      batch.set(doc(db, 'shipments', shipmentId, 'signatures', input.type), { ...record, custodyId: custodyRef.id }, { merge: true });
      batch.set(custodyRef, {
        kind: 'signature_captured',
        title: `${input.type === 'dealer' ? 'Dealer' : 'Customer'} signature`,
        detail: input.signerName,
        shipmentId, phase, signerName: input.signerName, driverId: user.uid,
        storagePath: attachment.storagePath, downloadURL: attachment.url,
        meta, createdAt: serverTimestamp(),
      });
      await batch.commit();
      await indexEvidenceOnShipment({ type: 'signature', phase, slot: input.type, storagePath: attachment.storagePath, downloadURL: attachment.url });
      await mirrorCase({ [`${input.type}Signed`]: true, [`${input.type}SignerName`]: input.signerName, [`${input.type}SignatureUrl`]: attachment.url });
      return { id: input.type, type: input.type, signerName: input.signerName, paths: input.paths, width: input.width, height: input.height, downloadURL: attachment.url, storagePath: attachment.storagePath, meta, driverId: user.uid };
    },
    [user, shipmentId, loadNumber, mirrorCase, logCustody, indexEvidenceOnShipment],
  );

  const saveOdometer = useCallback(
    async (phase: 'pickup' | 'delivery', value: number) => {
      if (!user || !shipmentId) return;
      const db = getFirebaseFirestore();
      const field = phase === 'pickup' ? 'odometerPickup' : 'odometerDelivery';
      await mirrorCase({ [field]: value });
      await setDoc(doc(db, 'shipments', shipmentId), { [field]: value, updatedAt: serverTimestamp() }, { merge: true });
      await logCustody('odometer_recorded', `${phase} odometer \u2022 ${value.toLocaleString()} mi`);
    },
    [user, shipmentId, mirrorCase, logCustody],
  );

  const discardDraft = useCallback(async (kind: 'evidence' | 'damage', recordId: string, phase: InspectionPhase) => {
    if (!user || !shipmentId) throw new Error('Select an assigned shipment.');
    const db = getFirebaseFirestore();
    const shipRef = doc(db, 'shipments', shipmentId);
    const target = doc(db, 'shipments', shipmentId, kind, recordId);
    await runTransaction(db, async tx => {
      const shipment = (await tx.get(shipRef)).data();
      const record = (await tx.get(target)).data();
      assertDiscardTarget(shipment, record, user.uid, phase);
      if (!shipment || !record) throw new Error('The photo is no longer available.');
      stageDiscard(tx, shipRef, target, record, shipment, kind, phase, user.uid);
    });
  }, [user, shipmentId]);
  const deleteEvidence = useCallback((id: string, phase: InspectionPhase) => discardDraft('evidence', id, phase), [discardDraft]);
  const deleteDamage = useCallback((id: string, phase: InspectionPhase) => discardDraft('damage', id, phase), [discardDraft]);

  const completePhase = useCallback(
    async (phase: 'pickup' | 'delivery', summary: Record<string, unknown>) => {
      if (!user || !shipmentId) return;
      // Idempotency guard: check the live shipment state before writing.
      // If pickup/delivery evidence is already marked complete in Firestore,
      // skip the duplicate write. The shipment doc is the source of truth.
      const db = getFirebaseFirestore();
      const shipSnap = await getDoc(doc(db, 'shipments', shipmentId));
      if (shipSnap.exists()) {
        const shipData = shipSnap.data() as Record<string, unknown>;
        const completeField = phase === 'pickup' ? 'pickupEvidenceComplete' : 'deliveryEvidenceComplete';
        if (shipData[completeField] === true) {
          // Already complete — skip duplicate custody event and shipment write.
          return;
        }
      }
      // Workflow selection is client-only metadata. The evidence case accepts
      // only the fields permitted by the vehicleEvidence rules.
      const counts = evidenceCaseCounts(summary);
      await mirrorCase(
        phase === 'pickup'
          ? { pickupComplete: true, pickupCompletedAt: serverTimestamp(), ...counts }
          : { deliveryComplete: true, deliveryCompletedAt: serverTimestamp(), ...counts },
      );
      await setDoc(
        doc(db, 'shipments', shipmentId),
        {
          [phase === 'pickup' ? 'pickupEvidenceComplete' : 'deliveryEvidenceComplete']: true,
          ...(phase === 'delivery' && summary.cargoWorkflow !== 'freight' ? { podStatus: 'uploaded' } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      await logCustody(
        phase === 'pickup' ? 'pickup_complete' : 'delivery_complete',
        phase === 'pickup' ? 'Pickup evidence complete' : 'Delivery evidence complete',
      );
    },
    [user, shipmentId, mirrorCase, logCustody],
  );

  const generateClaimsPackage = useCallback(async () => {
    if (!user || !shipmentId) return;
    const db = getFirebaseFirestore();
    try {
      // Read committed proof rather than relying on a listener that may not
      // have delivered the last camera shot before completion.
      const [photoSnap, damageSnap] = await Promise.all([
        getDocsFromServer(collection(db, 'shipments', shipmentId, 'evidence')),
        getDocsFromServer(collection(db, 'shipments', shipmentId, 'damage')),
      ]);
      const committedPhotos = photoSnap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<EvidenceRecord, 'id'>) }));
      const committedDamage = damageSnap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<DamageRecord, 'id'>) }));
      const pickupPhotos = committedPhotos.filter(e => e.phase === 'pickup').map(e => e.attachment.url);
      const deliveryPhotos = committedPhotos.filter(e => e.phase === 'delivery').map(e => e.attachment.url);
      const damagePhotos = committedDamage.flatMap(d => (d.photos ?? []).map(photo => photo.url));
      await setDoc(
        doc(db, 'claimsPackages', shipmentId),
        {
          shipmentId,
          driverId: user.uid,
          companyId: profile?.companyId ?? null,
          generatedAt: serverTimestamp(),
          pickupPhotoCount: pickupPhotos.length,
          deliveryPhotoCount: deliveryPhotos.length,
          damageCount: groupDamage(committedDamage).length,
          pickupPhotos,
          deliveryPhotos,
          damagePhotos,
          odometerPickup: odometer.pickup ?? null,
          odometerDelivery: odometer.delivery ?? null,
          dealerSignature: signatures.dealer
            ? { signerName: signatures.dealer.signerName, paths: signatures.dealer.paths }
            : null,
          customerSignature: signatures.customer
            ? { signerName: signatures.customer.signerName, paths: signatures.customer.paths }
            : null,
          custodyEventCount: custody.length,
          status: 'assembled',
        },
        { merge: true },
      );
      await logCustody('claims_package', 'Claims package assembled', `${pickupPhotos.length + deliveryPhotos.length} photos \u2022 ${groupDamage(committedDamage).length} damage reports`);
    } catch (e) {
      console.log('[evidence] claims package failed', e);
    }
  }, [user, shipmentId, signatures, custody, odometer, profile?.companyId, logCustody]);

  return useMemo(
    () => ({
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
      logCustody,
      completePhase,
      generateClaimsPackage,
    }),
    [evidence, damage, signatures, custody, odometer, status, capturePhoto, captureAdditionalPhoto, addDamage, saveSignature, saveOdometer, deleteEvidence, deleteDamage, logCustody, completePhase, generateClaimsPackage],
  );
}
