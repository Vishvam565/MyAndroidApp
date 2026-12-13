# AttendanceOS Startup Flow Implementation

## Previous behavior

The root navigator restored the local cache through the Firebase Auth state listener, then routed according to `profile.onboardingCompleted`. The welcome screen offered profile setup before authentication, the auth form always opened in sign-in mode, and an authenticated account with no local profile could be sent to setup before its cloud profile had been checked.

## New startup flow

- Firebase Auth continues to restore its persisted session through the existing single `onAuthStateChanged` listener.
- The existing native splash remains visible while the auth callback and local account cache are restored. The AttendanceOS animation then runs once for 1.8 seconds at the root and does not replay during tab or screen navigation.
- A returning account with a completed local profile reaches the dashboard immediately; Firestore synchronization runs in the background.
- If an authenticated account has no completed profile in its local cache, the app checks Firestore before deciding whether onboarding is needed. While that check is pending or unavailable, the app stays on the dashboard and uses only that UID's local cache. Sync errors expose a retry action.
- A signed-out first-time user sees Welcome with Sign In and Create Account actions. Each opens the existing auth screen in the selected mode. A successful new account with no profile goes to academic setup.
- Continue Offline and the isolated demo entry remain available. Local-only users with completed setup continue to use their cached dashboard.
- When the active UID changes, the previous account's state is cleared from memory before the next UID's local cache is loaded. Signing out does not delete the UID-scoped cache or cloud records.

## Authentication and navigation changes

- The existing Firebase Auth persistent session and listener are reused; no new navigation or authentication dependency was added.
- Startup route decisions are isolated in `src/utils/startupFlow.ts` and covered by unit tests.
- The auth route accepts a `mode` parameter and passes it to the existing sign-in/create-account form.
- Authenticated users with incomplete setup are directed to the profile setup step. A failed cloud profile check does not push an existing user into a profile flow that could overwrite unknown cloud data.

## Offline and dashboard behavior

- Firebase's existing AsyncStorage-backed Auth persistence remains the source of offline session restoration; there is no authentication bypass.
- The dashboard continues to calculate schedule, attendance, and percentages from the restored local state. It shows an Offline indicator when disconnected and a retry card when cloud sync fails.
- Existing dashboard empty states remain in place when there is no timetable or no attendance data. No sample attendance is inserted.
- No Firestore schema migration or cloud-record deletion was added. Existing `claimLocalDataForUser` reconciliation is unchanged: when a user signs in, it merges meaningful anonymous local data into that UID's cache, saves it, and then clears the guest bucket. Existing UID-scoped cloud records remain intact.

## Checks performed

- `npx vitest run`: 2 test files passed, 12 tests passed. Startup route tests cover hydration wait, first-time signed-out welcome, returning authenticated dashboard, incomplete-profile setup, unresolved cloud profile, logged-out welcome, and completion returning to dashboard.
- `npx tsc --noEmit`: passed.
- Targeted ESLint on changed application files: passed.
- `npx expo export --platform android --output-dir .expo/startup-flow-build`: passed; Android Hermes bundle exported.
- The initial sandboxed Android export attempt was blocked by Hermes subprocess `EPERM`; the same command succeeded with build permission.

## Remaining verification

Real-device Expo Go scenarios (including Firebase Console data, two accounts on one device, and airplane-mode startup) were not exercised in this environment. The automated route tests validate redirect decisions but do not simulate Firebase Auth or Firestore end-to-end. Those device scenarios should be checked with test accounts before release.
