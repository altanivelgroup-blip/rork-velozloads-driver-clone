import createContextHook from '@nkzw/create-context-hook';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getFirebaseAuth,
  getFirebaseFirestore,
  provisionUserRole,
} from '@/services/firebase';
import {
  AUTHORIZATION_ERROR_MESSAGE,
  AuthFlowError,
  CREDENTIAL_ERROR_MESSAGE,
  PROFILE_LOAD_ERROR_MESSAGE,
  buildPilotDriverIdentity,
  isDriverRoleValue,
  mapFirebaseAuthError,
  normalizeEmail,
  resolvePilotAccess,
  shouldPersistPilotProfile,
} from '@/services/pilotAuth';
import { isPilotModeEnabled } from '@/constants/features';
import type { CargoType } from '@/types/domain';
import { parseDriverClassification, type DriverClassification } from '@/utils/driverClassification';
import { normalizeHomeState, regionForHomeState, type HomeStateCode, type HomeRegion } from '@/utils/homeRegion';

export type EcosystemRole = 'driver' | 'dispatcher' | 'admin' | 'fleet_owner' | 'customer';

/**
 * Roles the deployed HQ claim-based rules recognize are UPPERCASE (e.g.
 * "DRIVER"). Historically this app wrote lowercase ("driver"). Compare
 * case-insensitively so both old and new profile documents resolve correctly.
 */
function isDriverRole(role: unknown): boolean {
  return isDriverRoleValue(role);
}

export type DriverEcosystemProfile = {
  uid: string;
  email: string;
  role: EcosystemRole | string;
  status: 'active' | 'pending' | 'suspended';
  /** Tenant claim key used by the deployed HQ Firestore rules. */
  tenantId?: string;
  /** Organization claim key used by the deployed HQ Firestore rules. */
  organizationId?: string;
  /** @deprecated legacy tenant key — superseded by tenantId/organizationId. */
  companyId?: string;
  companyName?: string;
  displayName?: string;
  phone?: string;
  homeState?: HomeStateCode;
  homeRegion?: HomeRegion;
  cdlStatus?: 'CDL' | 'Non-CDL';
  transportType?: 'Open' | 'Enclosed';
  carrierType?: 'Owner Operator' | 'Fleet';
  driverClassification?: DriverClassification;
  /** New registrations only; document completion reminder, not an eligibility grant. */
  documentOnboardingStartedAt?: unknown;
  truckCount?: number;
  trailerCount?: number;
  cargoType?: CargoType;
  /**
   * True when the session runs on an in-app temporary Pilot Driver identity
   * (no ecosystem profile exists yet). In-app only; never a claims change.
   */
  isPilotIdentity?: boolean;
  /**
   * Optional org operational policy: when true, an enterprise fleet requires a
   * dispatcher to approve driver departure after a passing inspection. Absent /
   * false means departure clears automatically. Never hardcoded per customer.
   */
  requiresDispatcherApproval?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
};

export type SignupPayload = {
  homeState: string;
  email: string;
  password: string;
  displayName?: string;
  cdlStatus: 'CDL' | 'Non-CDL';
  transportType: 'Open' | 'Enclosed';
  carrierType: 'Owner Operator' | 'Fleet';
  driverClassification: DriverClassification;
  truckCount: number;
  trailerCount: number;
  cargoType?: CargoType;
};

export type AuthStatus = 'loading' | 'authed' | 'guest' | 'wrong-role';

type AuthResolution = {
  profile: DriverEcosystemProfile | null;
  outcome: 'authed' | 'guest' | 'wrong-role';
};

/** Best-effort Firestore read that never throws. */
async function readDoc(
  db: ReturnType<typeof getFirebaseFirestore>,
  path: string,
  id: string,
): Promise<DocumentSnapshot | null> {
  try {
    return await getDoc(doc(db, path, id));
  } catch (e) {
    console.log(`[auth] read ${path}/${id} failed`, (e as { code?: string })?.code ?? e);
    return null;
  }
}

/**
 * Resolve post-authentication access for a REAL Firebase Auth user.
 * Under Pilot Mode a user with missing/stale claims enters via an in-app
 * Pilot Driver identity. No custom claims are ever read as a gate here and
 * no claims-writing function is ever called on this path.
 */
async function resolveAuthenticatedAccess(user: User): Promise<AuthResolution> {
  const db = getFirebaseFirestore();
  const [userSnap, driverSnap] = await Promise.all([
    readDoc(db, 'users', user.uid),
    readDoc(db, 'drivers', user.uid),
  ]);

  const userProfileRole =
    userSnap && userSnap.exists() ? ((userSnap.data() as { role?: unknown }).role ?? null) : null;
  const driverData = driverSnap && driverSnap.exists() ? (driverSnap.data() as Record<string, unknown>) : null;

  const decision = resolvePilotAccess({
    authenticated: true,
    pilotMode: isPilotModeEnabled,
    authUid: user.uid,
    authEmail: normalizeEmail(user.email),
    userProfileRole: typeof userProfileRole === 'string' ? userProfileRole : null,
    driverDocUid: typeof driverData?.uid === 'string' ? (driverData.uid as string) : null,
    driverDocEmail: typeof driverData?.email === 'string' ? (driverData.email as string) : null,
  });

  if (!decision.allowed) {
    if (decision.reason === 'impersonation-blocked') {
      console.warn('[auth] driver identity mismatch blocked — signing out');
      await signOut(getFirebaseAuth()).catch(() => {});
    }
    return { profile: null, outcome: decision.reason === 'pilot-disabled-role-mismatch' ? 'wrong-role' : 'guest' };
  }

  if (decision.mode === 'profile' && userSnap && userSnap.exists()) {
    return { profile: userSnap.data() as DriverEcosystemProfile, outcome: 'authed' };
  }

  // Pilot Mode: in-app temporary Pilot Driver identity (never a claims change).
  if (driverData) {
    const profile = buildPilotDriverIdentity({
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      existingEmail: typeof driverData.email === 'string' ? driverData.email : null,
      existingDisplayName: typeof driverData.displayName === 'string' ? driverData.displayName : null,
    });
    return { profile, outcome: 'authed' };
  }

  const identity = buildPilotDriverIdentity({
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
  });

  if (decision.shouldCreatePilotProfile && shouldPersistPilotProfile(user.email)) {
    try {
      await setDoc(
        doc(db, 'drivers', user.uid),
        {
          uid: user.uid,
          driverId: user.uid,
          email: identity.email,
          role: 'DRIVER',
          displayName: identity.displayName,
          isPilot: true,
          onboardingComplete: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } catch (e) {
      // The in-app identity still works even if the self-owned write fails.
      console.log('[auth] pilot driver profile write failed', (e as { code?: string })?.code ?? e);
    }
  }

  return { profile: { ...identity }, outcome: 'authed' };
}

export const [AuthProvider, useAuth] = createContextHook(() => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<DriverEcosystemProfile | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const auth = getFirebaseAuth();
    const unsub = onAuthStateChanged(auth, async (next) => {
      if (!next) {
        setUser(null);
        setProfile(null);
        setStatus('guest');
        return;
      }
      setUser(next);
      try {
        // Force-refresh the ID token so whatever claims exist are current
        // before Firestore reads. Claims are NOT a gate under Pilot Mode.
        await next.getIdToken(true);
      } catch (tokenErr) {
        console.log('[auth] token refresh failed during hydration', tokenErr);
      }
      try {
        const resolution = await resolveAuthenticatedAccess(next);
        setProfile(resolution.profile);
        setStatus(resolution.outcome);
      } catch (e) {
        console.log('[auth] hydration error', e);
        setProfile(null);
        setStatus('guest');
      }
    });
    return () => unsub();
  }, []);

  const signIn = useCallback(async (rawEmail: string, password: string) => {
    setError(null);
    const auth = getFirebaseAuth();
    const email = normalizeEmail(rawEmail);
    if (!email || !password) {
      throw new AuthFlowError('Email and password are required.', 'missing-credentials');
    }
    let cred: Awaited<ReturnType<typeof signInWithEmailAndPassword>>;
    try {
      cred = await signInWithEmailAndPassword(auth, email, password);
    } catch (e) {
      // Only real invalid-credential Firebase errors produce the credential
      // message; config/network/rate-limit problems get their own text.
      const msg = mapFirebaseAuthError(e);
      setError(msg);
      throw new AuthFlowError(msg, 'firebase-auth');
    }
    setUser(cred.user);
    try {
      await cred.user.getIdToken(true);
    } catch (tokenErr) {
      console.log('[auth] token refresh failed after sign-in', tokenErr);
    }
    try {
      const resolution = await resolveAuthenticatedAccess(cred.user);
      setProfile(resolution.profile);
      setStatus(resolution.outcome);
      if (resolution.outcome === 'wrong-role') {
        throw new AuthFlowError(AUTHORIZATION_ERROR_MESSAGE, 'authorization');
      }
      return resolution.profile;
    } catch (e) {
      if (e instanceof AuthFlowError) {
        setError(e.message);
        throw e;
      }
      // A signed-in user that fails profile resolution must NEVER see the
      // credential error — surface the distinct profile/authorization text.
      const code = (e as { code?: string })?.code;
      const msg =
        code === 'permission-denied' ? AUTHORIZATION_ERROR_MESSAGE : PROFILE_LOAD_ERROR_MESSAGE;
      setError(msg);
      throw new AuthFlowError(msg, 'profile-resolution');
    }
  }, []);

  const signUp = useCallback(async (payload: SignupPayload) => {
    setError(null);
    const homeState = normalizeHomeState(payload.homeState);
    const homeRegion = regionForHomeState(homeState);
    if (!homeState || !homeRegion) throw new Error('Select your home state before creating your account.');
    const driverClassification = parseDriverClassification(payload.driverClassification);
    if (!driverClassification) throw new Error('Select your operating relationship and compensation arrangement.');
    const auth = getFirebaseAuth();
    const email = normalizeEmail(payload.email);
    const cred = await createUserWithEmailAndPassword(auth, email, payload.password);

    // Provision DRIVER role + private tenant claims server-side (Admin SDK)
    // before any Firestore write. The function assigns a new driver to their
    // own uid tenant and preserves existing authorized tenancy on retries.
    // (Signup-only path; Pilot Mode login never calls this.)
    const provision = await provisionUserRole({
      role: 'DRIVER',
      displayName: payload.displayName,
    });
    // Force-refresh the ID token so the new claims are on the token before we
    // write to Firestore; the deployed claim-based rules require them.
    await cred.user.getIdToken(true);

    const tenantId = provision.claims.tenantId;
    const organizationId = provision.claims.organizationId;

    const db = getFirebaseFirestore();
    const profileDoc: DriverEcosystemProfile = {
      uid: cred.user.uid,
      email,
      role: 'DRIVER',
      status: 'active',
      tenantId,
      organizationId,
      // Mirror organizationId into the legacy companyId field so existing
      // tenant-scoped screens/queries keep working during the migration.
      companyId: organizationId,
      displayName: payload.displayName,
      homeState,
      homeRegion,
      cdlStatus: payload.cdlStatus,
      transportType: payload.transportType,
      carrierType: payload.carrierType,
      driverClassification,
      documentOnboardingStartedAt: serverTimestamp(),
      truckCount: payload.truckCount,
      trailerCount: payload.trailerCount,
      cargoType: payload.cargoType ?? 'auto',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    // Merge onto the doc the Cloud Function already created with the tenant stamp.
    await setDoc(doc(db, 'users', cred.user.uid), profileDoc, { merge: true });
    // Initialize driver operational profile in drivers collection
    await setDoc(
      doc(db, 'drivers', cred.user.uid),
      {
        uid: cred.user.uid,
        driverId: cred.user.uid,
        role: 'DRIVER',
        displayName: payload.displayName,
        tenantId,
        organizationId,
        cdlStatus: payload.cdlStatus,
        transportType: payload.transportType,
        carrierType: payload.carrierType,
        driverClassification,
        documentOnboardingStartedAt: serverTimestamp(),
        truckCount: payload.truckCount,
        trailerCount: payload.trailerCount,
        cargoType: payload.cargoType ?? 'auto',
        onboardingComplete: true,
        homeState,
        homeRegion,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    // Firestore replaces the server timestamp on read. Supply a temporary Date
    // only for the just-created session; never use this for authorization.
    const sessionProfile = { ...profileDoc, documentOnboardingStartedAt: new Date() };
    setProfile(sessionProfile);
    return sessionProfile;
  }, []);

  const sendReset = useCallback(async (email: string) => {
    setError(null);
    const auth = getFirebaseAuth();
    await sendPasswordResetEmail(auth, normalizeEmail(email));
  }, []);

  const logout = useCallback(async () => {
    const auth = getFirebaseAuth();
    await signOut(auth);
  }, []);

  const updateProfile = useCallback(async (patch: Partial<DriverEcosystemProfile>) => {
    if (!user) return;
    const db = getFirebaseFirestore();
    await updateDoc(doc(db, 'users', user.uid), { ...patch, updatedAt: serverTimestamp() });
    setProfile((p) => (p ? { ...p, ...patch } : p));
  }, [user]);

  // Atomic self-reported classification update; never changes tenancy, approval or legacy carrier type.
  const saveDriverClassification = useCallback(async (input: DriverClassification) => {
    const classification = parseDriverClassification(input);
    if (!user || !profile || profile.isPilotIdentity || !isDriverRole(profile.role) || !classification) throw new Error('classification-unavailable');
    const db = getFirebaseFirestore();
    const batch = writeBatch(db);
    const patch = { driverClassification: classification, updatedAt: serverTimestamp() };
    batch.update(doc(db, 'users', user.uid), patch);
    batch.update(doc(db, 'drivers', user.uid), patch);
    await batch.commit();
    setProfile(p => p?.uid === user.uid ? { ...p, driverClassification: classification } : p);
  }, [user, profile]);

  return useMemo(
    () => ({ user, profile, status, error, signIn, signUp, sendReset, logout, updateProfile, saveDriverClassification }),
    [user, profile, status, error, signIn, signUp, sendReset, logout, updateProfile, saveDriverClassification],
  );
});

export { CREDENTIAL_ERROR_MESSAGE };
