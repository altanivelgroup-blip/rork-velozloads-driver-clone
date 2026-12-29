import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseAuth, getFirebaseFirestore, getFirebaseFunctions } from '@/services/firebase';
import {
  composeSnapshot,
  parseStoredApproval,
  reviewDriverDocuments,
  walletDocumentFromRecord,
  type DriverApprovalSnapshot,
  type StoredApproval,
  type WalletDocument,
} from '@/services/driverApproval';

type ApprovalRequest = { language?: 'en' | 'es'; mode: 'run' | 'reconcile' };

async function postApproval(uid: string, body: ApprovalRequest): Promise<unknown> {
  const user = getFirebaseAuth().currentUser;
  if (!user || user.uid !== uid) throw new Error('unauthenticated');
  const check = httpsCallable<ApprovalRequest, { documentApproval: unknown }>(
    getFirebaseFunctions(), 'checkDriverDocuments',
  );
  const result = await check(body);
  return result.data;
}

export async function loadDriverWallet(uid: string): Promise<WalletDocument[]> {
  const db = getFirebaseFirestore();
  const snap = await getDocs(collection(db, 'drivers', uid, 'documents'));
  return snap.docs.map((item) => walletDocumentFromRecord(item.id, item.data() as Record<string, unknown>));
}

export async function loadStoredApproval(uid: string): Promise<StoredApproval | null> {
  const db = getFirebaseFirestore();
  const snap = await getDoc(doc(db, 'drivers', uid));
  if (!snap.exists()) return null;
  return parseStoredApproval((snap.data() as { documentApproval?: unknown }).documentApproval);
}

/** Ask the approval backend to clear a saved approval that no longer holds. Never calls the model. */
export async function reconcileDriverApproval(uid: string): Promise<void> {
  try {
    await postApproval(uid, { mode: 'reconcile' });
  } catch (error) {
    console.log('[approval-agent] reconcile failed', error instanceof Error ? error.name : 'reconcile-failed');
  }
}

/** Review the signed-in driver's wallet on the server. The app does not write documentApproval. */
export async function runDriverApproval(input: {
  uid: string;
  displayName?: string;
  language: 'en' | 'es';
}): Promise<DriverApprovalSnapshot> {
  const payload = await postApproval(input.uid, { language: input.language, mode: 'run' });
  const record = payload && typeof payload === 'object' ? (payload as { documentApproval?: unknown }).documentApproval : undefined;
  const stored = parseStoredApproval(record);
  if (!stored) throw new Error('invalid');
  const documents = await loadDriverWallet(input.uid);
  const local = reviewDriverDocuments({ displayName: input.displayName, documents });
  return composeSnapshot(local, stored);
}
