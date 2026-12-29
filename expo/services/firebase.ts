// Compatibility boundary for untouched cloned screens. The isolated
// HaulDirect app never mounts those screens/providers. If a legacy module is
// accidentally imported, it cannot access the previous Firebase project's
// database, storage, or Cloud Functions.
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { Functions } from 'firebase/functions';
import type { FirebaseStorage } from 'firebase/storage';
import { HAULDIRECT_FIREBASE_CONFIG } from '@/hauldirect/connection';
import { getHaulDirectApp, getHaulDirectAuth } from '@/hauldirect/firebase-auth';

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

export const firebaseConfig = HAULDIRECT_FIREBASE_CONFIG;

export type FirebaseDiagnostics = {
  projectId: string;
  appName: string;
  environment: string;
  authDomain: string;
};

export function getFirebaseDiagnostics(): FirebaseDiagnostics {
  return {
    projectId: firebaseConfig.projectId,
    appName: getHaulDirectApp().name,
    environment: process.env.EXPO_PUBLIC_APP_ENV ?? 'development',
    authDomain: firebaseConfig.authDomain,
  };
}

export function logFirebaseDiagnostics(): void {
  const { projectId, appName, environment } = getFirebaseDiagnostics();
  console.log(`[firebase] projectId=${projectId} app=${appName} env=${environment}`);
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

export function getFirebaseApp(): FirebaseApp { return getHaulDirectApp(); }
export function getFirebaseAuth(): Auth { return getHaulDirectAuth(); }

function isolated(): never {
  throw new Error('Legacy operational data is disabled during the HaulDirect connection test.');
}
export function getFirebaseFirestore(): Firestore { return isolated(); }
export function getFirebaseStorage(): FirebaseStorage { return isolated(); }
export function getFirebaseFunctions(): Functions { return isolated(); }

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

export async function provisionUserRole(_input: ProvisionUserRoleInput): Promise<ProvisionUserRoleResult> {
  return isolated();
}

// Retained for source compatibility only. This named app cannot point at the
// original project. New code uses the narrow HaulDirect auth module instead.
export const app: FirebaseApp = getHaulDirectApp();

export function getFirebaseArchitectureNotes(): string[] {
  return [
    'Auth: HaulDirect email/password, isolated in-memory session',
    'Operational data: authorized HaulDirect server endpoints only',
    'Legacy direct database, uploads and callable functions disabled',
  ];
}
