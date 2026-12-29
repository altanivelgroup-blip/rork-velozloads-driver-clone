import createContextHook from '@nkzw/create-context-hook';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  limit,
  type Unsubscribe,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import type { OperationalAttachment } from '@/services/operationalUpload';

/**
 * VelozLoads Driver — VIN Security + Driver Trust source of truth.
 *
 * Responsibilities:
 *  - per-vehicle VIN verification records keyed by shipment
 *  - VIN match / mismatch detection + duplicate detection
 *  - operational security event log (mismatch, unauthorized pickup, etc.)
 *  - driver trust score derived from verification history
 *
 * All writes are top-level Firestore documents (no nested serverTimestamp())
 * so they're safe for the same lifecycle audit that fixed the accept-load path.
 */

export type VinVerificationStatus = 'pending' | 'verified' | 'mismatch' | 'blocked';

export type VinVerification = {
  id: string;
  shipmentId: string;
  expectedVin: string;
  scannedVin: string;
  status: VinVerificationStatus;
  fraudScore: number;
  notes?: string;
  dealerAuthCode?: string;
  photos?: OperationalAttachment[];
  scanMethod?: string;
  verifiedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
};

export type SecurityEventKind =
  | 'vin-mismatch'
  | 'vin-duplicate'
  | 'vin-verified'
  | 'unauthorized-dealer'
  | 'pickup-blocked'
  | 'pickup-unblocked'
  | 'missing-data';

export type SecurityEvent = {
  id: string;
  driverId?: string;
  shipmentId?: string;
  kind: SecurityEventKind;
  severity: 'info' | 'attention' | 'critical';
  summary: string;
  payload?: Record<string, unknown>;
  createdAt?: unknown;
};

export type DriverTrust = {
  verificationScore: number;
  vinSuccessCount: number;
  vinMismatchCount: number;
  deliveryScore: number;
  complianceRating: 'A+' | 'A' | 'B' | 'C';
  dealerTrust: 'Premier' | 'Trusted' | 'Standard';
  totalVerifications: number;
};

/* ---------- VIN logic ---------- */

/** Normalize a VIN: uppercase + strip non-alphanumeric. */
export function normalizeVin(v: string): string {
  return v.replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

/** Partial mask: reveal first 3 + last 4. */
export function maskVin(v: string): string {
  const n = normalizeVin(v);
  if (n.length < 8) return n;
  return `${n.slice(0, 3)}••••••••••${n.slice(-4)}`;
}

/** Detect VIN-like suspicious patterns (repeating chars, sequential, too short). */
export function isSuspiciousVin(v: string): boolean {
  const n = normalizeVin(v);
  if (n.length !== 17) return true;
  // All same char.
  if (/^(.)\1+$/.test(n)) return true;
  // Excessive repetition.
  const counts: Record<string, number> = {};
  for (const c of n) counts[c] = (counts[c] ?? 0) + 1;
  if (Object.values(counts).some((c) => c > 8)) return true;
  // VIN cannot contain I, O, Q.
  if (/[IOQ]/.test(n)) return true;
  return false;
}

/** Compute a 0-100 fraud score against the expected VIN. Lower = safer. */
export function computeFraudScore(expected: string, scanned: string): number {
  const e = normalizeVin(expected);
  const s = normalizeVin(scanned);
  if (!s) return 100;
  if (e === s) return isSuspiciousVin(s) ? 25 : 2;
  // Hamming-ish distance for same length, otherwise large gap.
  let diff = Math.abs(e.length - s.length) * 6;
  const len = Math.min(e.length, s.length);
  for (let i = 0; i < len; i++) if (e[i] !== s[i]) diff += 6;
  if (isSuspiciousVin(s)) diff += 20;
  return Math.min(100, Math.max(0, diff));
}

export function deriveStatus(expected: string, scanned: string): VinVerificationStatus {
  if (!scanned) return 'pending';
  const e = normalizeVin(expected);
  const s = normalizeVin(scanned);
  if (e === s && !isSuspiciousVin(s)) return 'verified';
  if (e === s && isSuspiciousVin(s)) return 'mismatch';
  // Tolerate a single transposition / mis-scan as "mismatch" not "blocked".
  const score = computeFraudScore(expected, scanned);
  if (score >= 40) return 'blocked';
  return 'mismatch';
}

/* ---------- Context ---------- */

export const [VinSecurityProvider, useVinSecurity] = createContextHook(() => {
  const { user } = useAuth();
  const [verifications, setVerifications] = useState<VinVerification[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);

  // Subscribe to this driver's VIN verifications (across all shipments).
  useEffect(() => {
    if (!user) {
      setVerifications([]);
      setSecurityEvents([]);
      return;
    }
    const db = getFirebaseFirestore();
    const unsubs: Unsubscribe[] = [];
    try {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'vinVerifications'),
            where('driverId', '==', user.uid),
            orderBy('updatedAt', 'desc'),
            limit(80),
          ),
          (snap) => {
            setVerifications(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VinVerification, 'id'>) })),
            );
          },
          (err) => console.log('[vinSecurity] verifications listener error', err),
        ),
      );
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'securityEvents'),
            where('driverId', '==', user.uid),
            orderBy('createdAt', 'desc'),
            limit(40),
          ),
          (snap) => {
            setSecurityEvents(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SecurityEvent, 'id'>) })),
            );
          },
          (err) => console.log('[vinSecurity] securityEvents listener error', err),
        ),
      );
    } catch (e) {
      console.log('[vinSecurity] subscribe failed', e);
    }
    return () => {
      unsubs.forEach((u) => {
        try { u(); } catch {}
      });
    };
  }, [user]);

  /** Persist a VIN verification attempt and fan out a security event if mismatch/blocked. */
  const recordVerification = useCallback(
    async (input: {
      shipmentId: string;
      expectedVin: string;
      scannedVin: string;
      notes?: string;
      dealerAuthCode?: string;
      photos?: OperationalAttachment[];
      scanMethod?: 'camera-barcode' | 'camera-ocr';
    }): Promise<VinVerification | null> => {
      if (!user) return null;
      const db = getFirebaseFirestore();
      const expected = normalizeVin(input.expectedVin);
      const scanned = normalizeVin(input.scannedVin);
      const status = deriveStatus(expected, scanned);
      const fraudScore = computeFraudScore(expected, scanned);

      // Stable id: shipment+vin so re-scanning the same VIN updates rather than duplicates.
      const id = `${input.shipmentId}_${expected || 'na'}`;
      const docPayload: Record<string, unknown> = {
        id,
        driverId: user.uid,
        shipmentId: input.shipmentId,
        expectedVin: expected,
        scannedVin: scanned,
        status,
        fraudScore,
        notes: input.notes ?? null,
        dealerAuthCode: input.dealerAuthCode ?? null,
        photos: input.photos ?? [],
        scanMethod: input.scanMethod ?? null,
        verifiedAt: status === 'verified' ? serverTimestamp() : null,
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'vinVerifications', id), docPayload, { merge: true });
      } catch (e) {
        console.log('[vinSecurity] verification write failed', e);
        return null;
      }

      // Mirror onto the shipment doc so HQ + dealer portals see VIN posture immediately.
      try {
        await setDoc(
          doc(db, 'shipments', input.shipmentId),
          {
            vinSecurityStatus: status,
            vinFraudScore: fraudScore,
            vinUpdatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      } catch (e) {
        console.log('[vinSecurity] shipment mirror failed', e);
      }

      // Fan out a security event for mismatch / blocked / verified.
      try {
        if (status !== 'pending') {
          const kind: SecurityEventKind = status === 'verified' ? 'vin-verified' : status === 'blocked' ? 'pickup-blocked' : 'vin-mismatch';
          const severity: SecurityEvent['severity'] = status === 'verified' ? 'info' : status === 'blocked' ? 'critical' : 'attention';
          await addDoc(collection(db, 'securityEvents'), {
            driverId: user.uid,
            shipmentId: input.shipmentId,
            kind,
            severity,
            summary:
              status === 'verified'
                ? `VIN ${maskVin(expected)} verified at pickup.`
                : status === 'blocked'
                ? `Pickup blocked — VIN mismatch (score ${fraudScore}).`
                : `VIN mismatch flagged (score ${fraudScore}). Manual review required.`,
            payload: { expectedVin: expected, scannedVin: scanned, fraudScore },
            createdAt: serverTimestamp(),
          });
        }
      } catch (e) {
        console.log('[vinSecurity] security event fanout failed', e);
      }

      return {
        id,
        shipmentId: input.shipmentId,
        expectedVin: expected,
        scannedVin: scanned,
        status,
        fraudScore,
        notes: input.notes,
        dealerAuthCode: input.dealerAuthCode,
        photos: input.photos ?? [],
        scanMethod: input.scanMethod,
      };
    },
    [user],
  );

  /** Manually log a security event (e.g. missing data, unauthorized dealer contact). */
  const reportSecurityEvent = useCallback(
    async (input: { shipmentId?: string; kind: SecurityEventKind; severity: SecurityEvent['severity']; summary: string; payload?: Record<string, unknown> }) => {
      if (!user) return;
      const db = getFirebaseFirestore();
      try {
        await addDoc(collection(db, 'securityEvents'), {
          driverId: user.uid,
          shipmentId: input.shipmentId ?? null,
          kind: input.kind,
          severity: input.severity,
          summary: input.summary,
          payload: input.payload ?? null,
          createdAt: serverTimestamp(),
        });
      } catch (e) {
        console.log('[vinSecurity] reportSecurityEvent failed', e);
      }
    },
    [user],
  );

  /** Retrieve verifications for a specific shipment. */
  const verificationsForShipment = useCallback(
    (shipmentId: string): VinVerification[] => {
      return verifications.filter((v) => v.shipmentId === shipmentId);
    },
    [verifications],
  );

  /** Derive driver trust from verification history. */
  const trust = useMemo<DriverTrust>(() => {
    const total = verifications.length;
    const verified = verifications.filter((v) => v.status === 'verified').length;
    const mismatched = verifications.filter((v) => v.status === 'mismatch' || v.status === 'blocked').length;
    const verificationScore = total === 0 ? 92 : Math.round((verified / total) * 100);
    const deliveryScore = Math.min(99, 88 + verified - mismatched * 2);
    const complianceRating: DriverTrust['complianceRating'] =
      verificationScore >= 95 ? 'A+' : verificationScore >= 85 ? 'A' : verificationScore >= 70 ? 'B' : 'C';
    const dealerTrust: DriverTrust['dealerTrust'] =
      verified >= 10 && mismatched === 0 ? 'Premier' : mismatched <= 1 ? 'Trusted' : 'Standard';
    return {
      verificationScore,
      vinSuccessCount: verified,
      vinMismatchCount: mismatched,
      deliveryScore,
      complianceRating,
      dealerTrust,
      totalVerifications: total,
    };
  }, [verifications]);

  return useMemo(
    () => ({
      verifications,
      securityEvents,
      trust,
      recordVerification,
      reportSecurityEvent,
      verificationsForShipment,
    }),
    [verifications, securityEvents, trust, recordVerification, reportSecurityEvent, verificationsForShipment],
  );
});

