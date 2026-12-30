/**
 * Pure Pilot Mode authentication logic — no Firebase, React, or React Native
 * imports so it is fully unit-testable.
 *
 * Pilot Mode lets any REAL Firebase-authenticated user into the Driver app
 * when their role/tenant claims or ecosystem profile are missing or stale.
 * It never writes custom claims, never bypasses Firebase Auth, and never
 * lets one user adopt another driver's identity.
 */

/** The single Firebase project every VelozOS app must use. */
export const PILOT_PROJECT_ID = 'hauldirect-16e5a';

/** Pilot owner account: identity stays in-app only (no Firestore profile writes). */
export const PILOT_IN_APP_ONLY_EMAILS: ReadonlySet<string> = new Set([
  'altanivelgroup@gmail.com',
]);

/** Normalize an email for Firebase Auth + identity matching. */
export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function emailsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizeEmail(a) !== '' && normalizeEmail(a) === normalizeEmail(b);
}

export function isDriverRoleValue(role: unknown): boolean {
  return typeof role === 'string' && role.trim().toLowerCase() === 'driver';
}

/** True only for actual Firebase invalid-credential errors. */
export function isInvalidCredentialError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code ?? '';
  return (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  );
}

export const CREDENTIAL_ERROR_MESSAGE =
  'Email or password is incorrect. Check your credentials and try again.';
export const NETWORK_ERROR_MESSAGE =
  'Network problem reaching VelozOS. Check your internet connection and try again.';
export const CONFIG_ERROR_MESSAGE =
  'VelozOS sign-in is not configured for this environment. Contact support.';
export const RATE_LIMIT_ERROR_MESSAGE =
  'Too many sign-in attempts. Wait a moment and try again.';
export const ACCOUNT_DISABLED_MESSAGE =
  'This account has been disabled. Contact VelozOS support.';
export const GENERIC_AUTH_ERROR_MESSAGE = 'Unable to sign in right now. Please try again.';
export const PROFILE_LOAD_ERROR_MESSAGE =
  'Signed in, but your driver profile could not be loaded. Check your connection and try again.';
export const AUTHORIZATION_ERROR_MESSAGE =
  'Signed in, but this account is not authorized for the Driver app yet.';

/**
 * Map a Firebase Auth error to a user-facing message. ONLY real
 * invalid-credential codes produce the "email or password is incorrect"
 * message — configuration, network, rate-limit, and profile problems get
 * their own distinct text so a valid password is never reported as wrong.
 */
export function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return CREDENTIAL_ERROR_MESSAGE;
    case 'auth/invalid-email':
      return 'That email address looks invalid. Check it and try again.';
    case 'auth/network-request-failed':
      return NETWORK_ERROR_MESSAGE;
    case 'auth/configuration-not-found':
    case 'auth/operation-not-allowed':
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
    case 'auth/project-not-found':
    case 'auth/unauthorized-domain':
      return CONFIG_ERROR_MESSAGE;
    case 'auth/too-many-requests':
      return RATE_LIMIT_ERROR_MESSAGE;
    case 'auth/user-disabled':
      return ACCOUNT_DISABLED_MESSAGE;
    default: {
      if (err instanceof Error && err.message) {
        return err.message.replace(/^Firebase:\s*/i, '');
      }
      return GENERIC_AUTH_ERROR_MESSAGE;
    }
  }
}

/** Error thrown by the sign-in flow after successful mapping to a friendly message. */
export class AuthFlowError extends Error {
  readonly reason: string;
  constructor(message: string, reason: string) {
    super(message);
    this.name = 'AuthFlowError';
    this.reason = reason;
  }
}

export type PilotAccessInput = {
  /** Is there a real Firebase Auth user? */
  authenticated: boolean;
  /** Is Pilot Mode enabled (EXPO_PUBLIC_PILOT_MODE !== 'false')? */
  pilotMode: boolean;
  /** Firebase Auth uid of the signed-in user. */
  authUid: string | null;
  /** Firebase Auth email of the signed-in user. */
  authEmail: string | null;
  /** role field from users/{authUid}, or null when missing/denied. */
  userProfileRole: string | null;
  /** uid field stored inside drivers/{authUid}, or null when the doc is missing. */
  driverDocUid: string | null;
  /** email field stored inside drivers/{authUid}, or null. */
  driverDocEmail: string | null;
};

export type PilotAccessDecision = {
  allowed: boolean;
  mode: 'profile' | 'pilot' | 'denied';
  reason:
    | 'unauthenticated'
    | 'driver-profile'
    | 'pilot-existing-driver-profile'
    | 'pilot-new-identity'
    | 'pilot-in-app-only-identity'
    | 'impersonation-blocked'
    | 'pilot-disabled-role-mismatch'
    | 'pilot-disabled-no-profile';
  /** Only true when the caller may merge-create the self-owned drivers/{uid} doc. */
  shouldCreatePilotProfile: boolean;
  /** Always false: Pilot Mode never touches custom claims. */
  claimsTouched: false;
};

/**
 * Single decision point for Driver access. Identity safety rules:
 * - The driver profile considered is ALWAYS the document keyed by the
 *   authenticated user's own uid — never looked up by someone else's uid.
 * - A drivers/{uid} doc whose embedded uid does not match the authenticated
 *   uid is rejected outright (impersonation guard).
 */
export function resolvePilotAccess(input: PilotAccessInput): PilotAccessDecision {
  if (!input.authenticated || !input.authUid) {
    return {
      allowed: false,
      mode: 'denied',
      reason: 'unauthenticated',
      shouldCreatePilotProfile: false,
      claimsTouched: false,
    };
  }

  // Existing DRIVER ecosystem profile wins, regardless of claims freshness.
  if (isDriverRoleValue(input.userProfileRole)) {
    return {
      allowed: true,
      mode: 'profile',
      reason: 'driver-profile',
      shouldCreatePilotProfile: false,
      claimsTouched: false,
    };
  }

  if (input.pilotMode) {
    // Impersonation guard: never adopt a driver doc that belongs to someone else.
    if (input.driverDocUid !== null && input.driverDocUid !== input.authUid) {
      return {
        allowed: false,
        mode: 'denied',
        reason: 'impersonation-blocked',
        shouldCreatePilotProfile: false,
        claimsTouched: false,
      };
    }
    if (input.driverDocEmail !== null && input.driverDocEmail !== '' && input.authEmail &&
        !emailsMatch(input.driverDocEmail, input.authEmail)) {
      return {
        allowed: false,
        mode: 'denied',
        reason: 'impersonation-blocked',
        shouldCreatePilotProfile: false,
        claimsTouched: false,
      };
    }
    if (input.driverDocUid !== null) {
      return {
        allowed: true,
        mode: 'pilot',
        reason: 'pilot-existing-driver-profile',
        shouldCreatePilotProfile: false,
        claimsTouched: false,
      };
    }
    const inAppOnly = PILOT_IN_APP_ONLY_EMAILS.has(normalizeEmail(input.authEmail));
    return {
      allowed: true,
      mode: 'pilot',
      reason: inAppOnly ? 'pilot-in-app-only-identity' : 'pilot-new-identity',
      shouldCreatePilotProfile: !inAppOnly,
      claimsTouched: false,
    };
  }

  return {
    allowed: false,
    mode: 'denied',
    reason: isDriverRoleValue(input.userProfileRole ?? undefined)
      ? 'driver-profile'
      : input.userProfileRole
        ? 'pilot-disabled-role-mismatch'
        : 'pilot-disabled-no-profile',
    shouldCreatePilotProfile: false,
    claimsTouched: false,
  };
}

export type PilotDriverIdentityInput = {
  uid: string;
  email: string | null;
  displayName: string | null;
  existingEmail?: string | null;
  existingDisplayName?: string | null;
};

/** In-app temporary Pilot Driver identity used when no ecosystem profile exists. */
export function buildPilotDriverIdentity(input: PilotDriverIdentityInput): {
  uid: string;
  email: string;
  role: 'driver';
  status: 'active';
  displayName: string;
  isPilotIdentity: true;
} {
  const email = normalizeEmail(input.existingEmail || input.email) || 'pilot@veloz-os.local';
  const displayName =
    input.existingDisplayName || input.displayName || email.split('@')[0] || 'Pilot Driver';
  return { uid: input.uid, email, role: 'driver', status: 'active', displayName, isPilotIdentity: true };
}

/**
 * Whether a pilot driver profile may be persisted to Firestore for this email.
 * Pilot owner accounts keep a purely in-app identity.
 */
export function shouldPersistPilotProfile(email: string | null | undefined): boolean {
  return !PILOT_IN_APP_ONLY_EMAILS.has(normalizeEmail(email));
}
