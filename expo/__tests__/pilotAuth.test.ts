import { describe, expect, test } from 'bun:test';

const { firebaseConfig, getFirebaseDiagnostics } = await import('@/services/firebase');
const {
  CREDENTIAL_ERROR_MESSAGE,
  NETWORK_ERROR_MESSAGE,
  CONFIG_ERROR_MESSAGE,
  PILOT_IN_APP_ONLY_EMAILS,
  buildPilotDriverIdentity,
  mapFirebaseAuthError,
  normalizeEmail,
  resolvePilotAccess,
  shouldPersistPilotProfile,
} = await import('@/services/pilotAuth');

/** Helper: a decision input for a real Firebase-authenticated user. */
function accessInput(overrides: Partial<Parameters<typeof resolvePilotAccess>[0]> = {}) {
  return {
    authenticated: true,
    pilotMode: true,
    authUid: 'uid-A',
    authEmail: 'driver@example.com',
    userProfileRole: null,
    driverDocUid: null,
    driverDocEmail: null,
    ...overrides,
  };
}

describe('pilot auth: firebase project', () => {
  test('the Driver app is pinned to the hauldirect-16e5a Firebase project', () => {
    expect(firebaseConfig.projectId).toBe('hauldirect-16e5a');
    expect(getFirebaseDiagnostics().projectId).toBe('hauldirect-16e5a');
  });

  test('diagnostics expose only projectId/app/environment — never secrets', () => {
    const d = getFirebaseDiagnostics();
    const keys = Object.keys(d);
    expect(keys).toContain('projectId');
    expect(keys).not.toContain('apiKey');
    expect(keys).not.toContain('appId');
    expect(JSON.stringify(d)).not.toContain('AIza');
  });
});

describe('pilot auth: access decisions', () => {
  test('a valid authenticated user with MISSING claims and no profile enters Pilot Mode', () => {
    const decision = resolvePilotAccess(
      accessInput({ userProfileRole: null, driverDocUid: null }),
    );
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('pilot');
    expect(decision.shouldCreatePilotProfile).toBe(true);
    expect(decision.claimsTouched).toBe(false);
  });

  test('the owner with stale SUPER_ADMIN claims enters as in-app Pilot Driver without touching server claims', () => {
    const decision = resolvePilotAccess(
      accessInput({
        authUid: 'owner-uid',
        authEmail: 'altanivelgroup@gmail.com',
        userProfileRole: 'SUPER_ADMIN',
        driverDocUid: null,
      }),
    );
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('pilot');
    expect(decision.reason).toBe('pilot-in-app-only-identity');
    // In-app identity only: no Firestore profile write, no claims change.
    expect(decision.shouldCreatePilotProfile).toBe(false);
    expect(decision.claimsTouched).toBe(false);
    expect(PILOT_IN_APP_ONLY_EMAILS.has('altanivelgroup@gmail.com')).toBe(true);
    expect(shouldPersistPilotProfile('altanivelgroup@gmail.com')).toBe(false);
  });

  test('an authenticated user with stale DRIVER claims still enters via their profile', () => {
    const decision = resolvePilotAccess(
      accessInput({ userProfileRole: 'DRIVER', driverDocUid: 'uid-A' }),
    );
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('profile');
    expect(decision.shouldCreatePilotProfile).toBe(false);
  });

  test('unauthenticated access remains denied', () => {
    const decision = resolvePilotAccess(accessInput({ authenticated: false, authUid: null }));
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('unauthenticated');
  });

  test('one user cannot assume another driver identity (uid mismatch blocked)', () => {
    const decision = resolvePilotAccess(
      accessInput({ authUid: 'uid-A', driverDocUid: 'uid-B' }),
    );
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('impersonation-blocked');
    expect(decision.shouldCreatePilotProfile).toBe(false);
  });

  test('one user cannot adopt a driver doc whose email belongs to someone else', () => {
    const decision = resolvePilotAccess(
      accessInput({
        authUid: 'uid-A',
        authEmail: 'a@example.com',
        driverDocUid: 'uid-A',
        driverDocEmail: 'other-driver@example.com',
      }),
    );
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('impersonation-blocked');
  });

  test('pilot mode disabled: non-driver role is denied (wrong-role), no profile is denied', () => {
    const wrongRole = resolvePilotAccess(
      accessInput({ pilotMode: false, userProfileRole: 'SUPER_ADMIN' }),
    );
    expect(wrongRole.allowed).toBe(false);
    expect(wrongRole.reason).toBe('pilot-disabled-role-mismatch');

    const noProfile = resolvePilotAccess(accessInput({ pilotMode: false }));
    expect(noProfile.allowed).toBe(false);
    expect(noProfile.reason).toBe('pilot-disabled-no-profile');
  });
});

describe('pilot auth: error mapping', () => {
  test('invalid password maps ONLY real credential errors to the credential message', () => {
    expect(mapFirebaseAuthError({ code: 'auth/invalid-credential' })).toBe(
      CREDENTIAL_ERROR_MESSAGE,
    );
    expect(mapFirebaseAuthError({ code: 'auth/wrong-password' })).toBe(CREDENTIAL_ERROR_MESSAGE);
    expect(CREDENTIAL_ERROR_MESSAGE).toContain('incorrect');
  });

  test('network, configuration, and rate-limit problems get DISTINCT messages', () => {
    expect(mapFirebaseAuthError({ code: 'auth/network-request-failed' })).toBe(
      NETWORK_ERROR_MESSAGE,
    );
    expect(mapFirebaseAuthError({ code: 'auth/configuration-not-found' })).toBe(
      CONFIG_ERROR_MESSAGE,
    );
    expect(mapFirebaseAuthError({ code: 'auth/too-many-requests' })).toContain('Too many');
    expect(NETWORK_ERROR_MESSAGE).not.toBe(CREDENTIAL_ERROR_MESSAGE);
    expect(CONFIG_ERROR_MESSAGE).not.toBe(CREDENTIAL_ERROR_MESSAGE);
  });
});

describe('pilot auth: identity building', () => {
  test('email normalization trims and lowercases before sign-in matching', () => {
    expect(normalizeEmail('  AltanivelGroup@Gmail.COM ')).toBe('altanivelgroup@gmail.com');
    expect(normalizeEmail(null)).toBe('');
  });

  test('pilot identity uses the authenticated uid and email — never another driver', () => {
    const identity = buildPilotDriverIdentity({
      uid: 'owner-uid',
      email: 'AltanivelGroup@Gmail.com',
      displayName: null,
    });
    expect(identity.uid).toBe('owner-uid');
    expect(identity.email).toBe('altanivelgroup@gmail.com');
    expect(identity.role).toBe('driver');
    expect(identity.isPilotIdentity).toBe(true);
  });
});
