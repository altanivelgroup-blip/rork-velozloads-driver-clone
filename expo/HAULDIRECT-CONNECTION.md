# HaulDirect Driver — Firebase connection checkpoint (draft only)

This branch is based on the completed black-and-gold redesign. It is a standalone
Expo **connection test**, not an operational driver build. The original route
screens, gold palette, components, evidence capture and feature source remain in
the repository. The connection test reuses the themed login components and both
languages, but never mounts the inherited route tree, auth/pilot provider,
marketplace, location background task, wallet, emergency, or data sync providers.

## What is isolated

- The registered HaulDirect Driver Firebase web client SDK config is pinned to
  `hauldirect-16e5a` and the newly registered Driver app ID. Its public client
  identifiers are part of the mobile bundle by design; do not use an Admin
  service account or any private server credential.
- Named Firebase app `hauldirect-driver`; mismatched SDK configurations are
  refused, not replaced with the default Firebase app. Email/password
  authentication is session-only (in memory) during this checkpoint.
- The cloned direct Firestore, Storage and callable Functions compatibility
  accessors fail closed. No old pilot role provisioning is available in this test.
- The iOS identifier is provisionally `com.hauldirect.driver`, matching Android;
  the scheme is `hauldirect-driver`, and the inherited EAS project association
  was removed. The Android icon background matches the approved black palette.
  The Rork slug is retained in the draft; the standalone start uses Expo instead
  of the old Rork start command. Do not run any EAS, Swift, Rork Functions,
  store submission or other deployment until identities and scopes are reviewed.
- The separate legacy Swift, legal web and functions folders remain untouched.
  The Expo test entry does not import any of them.

## Local validation

Run `npm run test:hauldirect` from `expo/` using Node 22.18+ or 24.
The tests use synthetic tokens and mock responses. No network or production
database is contacted by these tests.

For device sign-in, install the project dependencies and use `npm start`
from `expo/` (standalone Expo, not the old Rork project command). Only use a
dedicated test driver account provisioned by the HaulDirect Operator Center.
Do not use an existing Veloz account. No app-store or EAS build is required
for this checkpoint. Device/Expo Go compatibility and full typecheck must be
verified separately.

## Driver profile handshake (opt-in)

The initial build has no default backend origin. To allow an authorized driver
profile test, set `EXPO_PUBLIC_HAULDIRECT_API_ORIGIN` in `expo/.env.local` to an
explicitly approved, pinned HaulDirect deployment. Restart Expo after setting it.

Before a bearer token is sent, the client performs a read-only GET
`/api/config` and requires live mode and the correct Firebase project and auth
domain. It validates ID token project/subject claims locally (not a substitute
for server verification), then calls GET `/api/driver/me`. That existing server
endpoint independently verifies the token and checks for an active driver
profile. The app checks returned email/identity and displays only the verified
driver's name. It sends no Firestore writes, signup, password resets, operational
updates, or evidence uploads.

A real backend origin must be approved and the backend actually configured
before performing this profile check. The previously verified isolated PR
preview is demo-only and will be rejected. Web preview CORS and real-device
network behavior have not been verified; use a controlled native test when
available. Do not loosen Firestore rules or enable pilot mode to fix a failed
check.

## Next checkpoint

1. Verify Firebase sign-in with a new test driver and invalid credentials.
2. Verify the real active profile endpoint on an authorized HaulDirect test
   deployment; reject disabled/unregistered accounts.
3. Wire the existing gold driver screens, assigned shipments, and protected
   pickup/delivery evidence through the role-scoped server API; preserve the
   Operator Center and owner-operator role requirements. Only the Operator
   Center should assign jobs; do not reuse Veloz marketplace acceptance.
4. Verify two-driver separation, evidence locks, messaging, GPS and true device
   functionality before unlocking the operational app or merging this draft.

Rollback: close/revert this draft branch. Main and the original applications
remain unaffected. Do not run the legacy main clone against real accounts until
its inherited connections are isolated.

The next, separate draft checkpoint for read-only assignments is described in
`HAULDIRECT-PHASE3.md`. It does not unlock the old operational route tree.
