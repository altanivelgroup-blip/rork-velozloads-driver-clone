import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAuth, inMemoryPersistence, type Auth, type User } from 'firebase/auth';
import {
  selectHaulDirectApp,
  assertHaulDirectConfig,
  assertHaulDirectIdentity,
  type AuthIdentity,
} from './connection';

export function getHaulDirectApp(): FirebaseApp {
  return selectHaulDirectApp(getApps(), (config, name) => initializeApp(config, name));
}

let auth: Auth | undefined;
export function getHaulDirectAuth(): Auth {
  const app = getHaulDirectApp();
  if (!auth) {
    // No reused default app, no persisted cloned session, no silent fallback.
    auth = initializeAuth(app, { persistence: inMemoryPersistence });
  }
  assertHaulDirectConfig(auth.app.options);
  return auth;
}

export async function readHaulDirectIdentity(user: User, forceRefresh = true): Promise<AuthIdentity> {
  const result = await user.getIdTokenResult(forceRefresh);
  const identity = { uid: user.uid, email: user.email, token: result.token, claims: result.claims };
  assertHaulDirectIdentity(identity);
  return identity;
}
