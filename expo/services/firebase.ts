import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, initializeAuth, type Auth } from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import { Platform } from 'react-native';

export type FirebaseCollection =
  | 'drivers'
  | 'equipment'
  | 'loads'
  | 'trips'
  | 'inspections'
  | 'documents'
  | 'messages'
  | 'walletPayouts'
  | 'emergencyRequests';

export type AuthDriverProfile = {
  uid: string;
  email: string;
  cdlStatus: 'CDL' | 'Non-CDL';
  transportType: 'Open' | 'Enclosed';
  carrierType: 'Owner Operator' | 'Fleet';
  truckCount: number;
  trailerCount: number;
};

export const firebaseConfig = {
  apiKey: 'AIzaSyDhtpmD-FPZZBHwSluqGPkqxWKwwNQBnKU',
  authDomain: 'hauldirect-16e5a.firebaseapp.com',
  projectId: 'hauldirect-16e5a',
  storageBucket: 'hauldirect-16e5a.firebasestorage.app',
  messagingSenderId: '332551265470',
  appId: '1:332551265470:web:a5efb080bd278d5bded2ef',
} as const;

export type FirebaseDiagnostics = {
  projectId: string;
  appName: string;
  environment: string;
  authDomain: string;
};

/**
 * Safe development diagnostic: reports ONLY projectId, app name, and
 * environment — never API keys, tokens, passwords, or secrets.
 */
export function getFirebaseDiagnostics(): FirebaseDiagnostics {
  const environment =
    process.env.EXPO_PUBLIC_APP_ENV ??
    (process.env.NODE_ENV === 'production' ? 'production' : 'development');
  return {
    projectId: firebaseConfig.projectId,
    appName: getFirebaseApp().name,
    environment,
    authDomain: firebaseConfig.authDomain,
  };
}

let diagnosticsLogged = false;

/** Log the Firebase project/app/environment once per session (no secrets). */
export function logFirebaseDiagnostics(): void {
  if (diagnosticsLogged) return;
  diagnosticsLogged = true;
  const d = getFirebaseDiagnostics();
  console.log(`[firebase] projectId=${d.projectId} app=${d.appName} env=${d.environment}`);
  if (d.projectId !== 'hauldirect-16e5a') {
    console.warn('[firebase] UNEXPECTED projectId — HaulDirect requires hauldirect-16e5a');
  }
  if (!firebaseConfig.apiKey || !firebaseConfig.appId) {
    console.warn('[firebase] Firebase configuration is incomplete');
  }
}

export const firebaseCollections: FirebaseCollection[] = [
  'drivers',
  'equipment',
  'loads',
  'trips',
  'inspections',
  'documents',
  'messages',
  'walletPayouts',
  'emergencyRequests',
];

/**
 * Initialize (or reuse) the Firebase app. Safe to call multiple times across
 * fast refresh and route remounts.
 */
export function getFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  return initializeApp(firebaseConfig);
}

let authInstance: Auth | null = null;

export function getFirebaseAuth(): Auth {
  if (authInstance) return authInstance;
  const app = getFirebaseApp();
  if (Platform.OS === 'web') {
    authInstance = getAuth(app);
    return authInstance;
  }
  try {
    // Firebase v12 still ships getReactNativePersistence but its typings are unstable.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getReactNativePersistence } = require('firebase/auth') as {
      getReactNativePersistence?: (storage: typeof AsyncStorage) => unknown;
    };
    if (typeof getReactNativePersistence === 'function') {
      authInstance = initializeAuth(app, {
        persistence: getReactNativePersistence(AsyncStorage) as never,
      });
      return authInstance;
    }
  } catch (err) {
    console.log('[firebase] RN persistence unavailable, using default', err);
  }
  try {
    authInstance = initializeAuth(app);
  } catch {
    authInstance = getAuth(app);
  }
  return authInstance;
}

export function getFirebaseFirestore(): Firestore {
  return getFirestore(getFirebaseApp());
}

export function getFirebaseStorage(): FirebaseStorage {
  return getStorage(getFirebaseApp());
}

/** Cloud Functions handle, pinned to the region the HQ functions deploy to. */
export function getFirebaseFunctions(): Functions {
  return getFunctions(getFirebaseApp(), 'us-central1');
}

export type ProvisionUserRoleInput = {
  role: 'DRIVER' | 'SHIPPER' | 'DEALERSHIP_USER';
  organizationId?: string;
  tenantId?: string;
  displayName?: string;
};

export type ProvisionUserRoleResult = {
  success: boolean;
  alreadyProvisioned: boolean;
  claims: {
    role: string;
    tenantId: string;
    organizationId: string;
    status: string;
  };
};

/**
 * Calls the HQ `provisionUserRole` callable Cloud Function to stamp the
 * DRIVER role + tenant custom claims onto the current user. Must be invoked
 * while signed in; the caller should then force-refresh the ID token
 * (`getIdToken(true)`) before any Firestore access so the deployed
 * claim-based security rules pass.
 */
export async function provisionUserRole(
  input: ProvisionUserRoleInput,
): Promise<ProvisionUserRoleResult> {
  const fns = getFirebaseFunctions();
  const callable = httpsCallable<ProvisionUserRoleInput, ProvisionUserRoleResult>(
    fns,
    'provisionUserRole',
  );
  const res = await callable(input);
  return res.data;
}

export const app: FirebaseApp = getFirebaseApp();
logFirebaseDiagnostics();

/**
 * Architecture notes for future scaling: Auth providers, Firestore collections,
 * Cloud Storage buckets, and Cloud Functions integration points.
 */
export function getFirebaseArchitectureNotes(): string[] {
  return [
    'Auth: email/password, future Apple/Google provider linking',
    'Firestore: driver-scoped operational collections',
    'Storage: documents, BOL PDFs, inspection and damage photos',
    'Cloud Functions: AI load matching, emergency coordination, payout webhooks',
  ];
}
