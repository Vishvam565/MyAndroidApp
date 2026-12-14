# AttendanceOS Android APK Release & EAS Update Guide

This document defines the release and over-the-air (OTA) update workflow for **AttendanceOS** (`C:\Project\Att\MyAndroidApp`, repository `Vishvam565/MyAndroidApp`, branch `main`).

---

## 1. Current Android & EAS Configuration

| Setting | Configured Value | Source |
|---|---|---|
| **Android Package ID** | `com.vishvam_modiiiiii.attendanceos` | `app.json` (`expo.android.package`) |
| **App Version** | `1.0.0` | `app.json` (`expo.version`) |
| **Build Number (`versionCode`)** | Managed remotely on EAS (`autoIncrement: true`) | `eas.json` (`cli.appVersionSource: "remote"`) |
| **EAS Project ID** | `f68a7ed1-e6a5-448b-a507-28e2dbf7c62a` | `app.json` (`expo.extra.eas.projectId`) |
| **Updates Endpoint** | `https://u.expo.dev/f68a7ed1-e6a5-448b-a507-28e2dbf7c62a` | `app.json` (`expo.updates.url`) |
| **Runtime Compatibility Policy** | `fingerprint` | `app.json` (`expo.runtimeVersion.policy`) |
| **Expo Updates SDK** | `~58.0.23` | `package.json` |

### Build Profiles (`eas.json`)

| Profile | Channel | Output Type | Distribution | Purpose |
|---|---|---|---|---|
| `development` | `development` | Dev Client | `internal` | Development client debugging |
| `preview` | `preview` | Standalone `.apk` | `internal` | Pre-release QA / internal testing |
| `production-apk` | `production` | Standalone `.apk` | `internal` | Standalone production APK for GitHub Releases |
| `production` | `production` | Android App Bundle `.aab` | store default | Play Store distribution (if needed later) |

---

## 2. Environment Variables for Cloud Builds

Because `.env.local` is excluded by `.gitignore`, set all required `EXPO_PUBLIC_FIREBASE_*` keys in EAS Environment Variables for `preview` and `production` before running `eas build` or `eas update`:

```powershell
cd C:\Project\Att\MyAndroidApp
eas env:list --environment production
```

Never hardcode Firebase credentials in source files or commit `.env.local`.

---

## 3. Update Strategy: OTA Update vs. New APK Build

### A. When to Publish an EAS OTA Update (`eas update`)

Use OTA updates **only** when native binaries, permissions, plugins, and `package.json` native modules have **not** changed:

- JavaScript / TypeScript code changes
- React Native UI/UX adjustments and theme fixes
- Bug fixes in `src/`
- Attendance calculation updates (`src/utils/attendanceCalculationEngine.ts`)
- Timetable parsing improvements (`src/services/timetableParser.ts`)
- Pure JS copy or asset updates compatible with the existing native runtime

**How `runtimeVersion.policy: "fingerprint"` protects users**:
Expo computes a cryptographic fingerprint of native dependencies, plugins, permissions, and native configuration. If an update changes native code or plugins, its fingerprint differs from installed APKs, preventing incompatible JS bundles from crashing older builds.

### B. When You MUST Build & Release a New APK (`eas build`)

Build a new standalone APK whenever any of the following change:

- Adding, upgrading, or removing a native Expo/React Native dependency in `package.json` (for example `expo-notifications`, `expo-sqlite`, `react-native-*`)
- Modifying Android permissions, `app.json` plugins, `scheme`, adaptive icons, or splash configuration
- Upgrading the Expo SDK version
- Changing `expo.android.package` or native-incompatible config

*(Note: Never change `expo.android.package` on shipped apps unless intentionally publishing a separate app, because Android uses the package ID + signing key to preserve app data across upgrades.)*

---

## 4. Data & Signing Credential Safety

1. **Signing Keystore**: EAS manages and stores Android signing credentials per project ID (`f68a7ed1-e6a5-448b-a507-28e2dbf7c62a`). Inspect status without exposing keys:
   ```powershell
   eas credentials -p android
   ```
   Never reset or delete the production keystore once users have installed the APK; otherwise Android will reject in-place APK upgrades.
2. **Offline & Cloud Data Preservation**:
   - Local `AsyncStorage` data (`@attendai_cache_v2:*`, outbox queue, notifications, preferences, and theme settings) and Firebase Auth persisted sessions remain intact across both OTA updates and same-key APK upgrades.
   - Cloud Firestore records remain isolated per authenticated `ownerUid`.

---

## 5. GitHub Releases & OTA Publishing Workflows

### Workflow A — Building & Publishing a Standalone APK via GitHub Releases

1. **Verify codebase locally first**:
   ```powershell
   cd C:\Project\Att\MyAndroidApp
   npx tsc --noEmit -p tsconfig.json
   npm run lint
   npm test
   ```
2. **Bump `expo.version` in `app.json`** for a new release (e.g., `1.0.0` → `1.1.0`), then commit & tag cleanly after approval. *(EAS automatically increments Android `versionCode` remotely because `autoIncrement: true` and `appVersionSource: "remote"` are enabled.)*
3. **Run the production APK build on EAS**:
   ```powershell
   eas build -p android --profile production-apk
   ```
4. **Download the `.apk`** from the build link printed by EAS CLI (or from Expo Dashboard → Builds). Do **not** commit `.apk` binaries to Git source (`.gitignore` excludes `*.apk` and `*.aab`).
5. **Create a GitHub Release**:
   - Open `https://github.com/Vishvam565/MyAndroidApp/releases/new`
   - Choose/create tag matching the app version (e.g. `v1.0.0`) on `main`
   - Title the release clearly (e.g. `AttendanceOS v1.0.0 (Android APK)`) and summarize changelog highlights
   - Attach the downloaded `.apk` file (for example `attendanceos-v1.0.0.apk`) as a Release asset
   - Publish the release so testers/students install directly from GitHub Releases.

### Workflow B — Publishing an Over-the-Air Update (`eas update`)

After a compatible `production` / `production-apk` APK is installed on devices:

```powershell
cd C:\Project\Att\MyAndroidApp

# Verify code & tests before publishing
npx tsc --noEmit -p tsconfig.json
npm run lint
npm test

# Publish OTA update to the production channel
eas update --channel production --message "Describe your fix or improvement"
```

For `preview` APKs (`channel: "preview"`):

```powershell
eas update --channel preview --message "Preview QA fix"
```
