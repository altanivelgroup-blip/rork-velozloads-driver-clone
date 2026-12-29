/** Secure marketplace remains opt-in until backend rules, index, and function are deployed. */
export const isSecureMarketplaceEnabled: boolean =
  process.env.EXPO_PUBLIC_SECURE_MARKETPLACE_ENABLED === 'true';

/**
 * Pilot Mode: any REAL Firebase-authenticated user may enter the Driver app
 * even when role/tenant claims or the ecosystem profile are missing or stale.
 * Disable explicitly with EXPO_PUBLIC_PILOT_MODE=false (on by default).
 */
export const isPilotModeEnabled: boolean = process.env.EXPO_PUBLIC_PILOT_MODE !== 'false';
