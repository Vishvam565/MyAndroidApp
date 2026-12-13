# AttendanceOS — Production Hardening & Cleanup Report

**Project Root:** `c:\Project\Att\MyAndroidApp`  
**Stack:** Expo SDK 58 (`~58.1.3`), React Native `0.88.2`, TypeScript `~6.0.3`, Firebase JS SDK (`^13.5.0`), AsyncStorage + Outbox Sync Engine  
**Verification Date:** December 13, 2026

---

## 1. Cleanup Summary

All dead Expo starter boilerplate, unreferenced template components/hooks/styles, unused asset files, and unused packages were audited across `src/`, `app.json`, `scripts/`, and `assets/` before removal so no dynamic route, Expo plugin, or Reanimated runtime requirement was broken.

### Removed Dead Source, Hook, Style & Script Files
- `src/components/attend/CloudAuthModal.tsx` (replaced by route `src/app/auth.tsx`)
- `src/components/external-link.tsx` (unreferenced starter component; only consumer of `expo-web-browser`)
- `src/components/hint-row.tsx` (unreferenced starter component)
- `src/components/web-badge.tsx` (unreferenced starter component)
- `src/components/ui/collapsible.tsx` (unreferenced starter component; only consumer of `expo-symbols`)
- `src/components/themed-text.tsx` & `src/components/themed-view.tsx` (referenced only by deleted starter components)
- `src/constants/theme.ts` & `src/global.css` (referenced only by deleted starter components)
- `src/hooks/use-theme.ts`, `src/hooks/use-color-scheme.ts`, `src/hooks/use-color-scheme.web.ts` (unreferenced outside deleted starter components)
- `src/components/animated-icon.tsx`, `src/components/animated-icon.web.tsx`, `src/components/animated-icon.module.css` (updated `src/app/_layout.tsx` to import `AnimatedSplashOverlay` directly from `@/components/AnimatedSplashOverlay`)
- `scripts/reset-project.js` and its `"reset-project"` npm script from `package.json`

### Removed Unused Assets
Removed **~4.0 MB** of unused template and reference media files (keeping only the 8 verified assets referenced by `app.json`, `AnimatedSplashOverlay.tsx`, `UiPrimitives.tsx`, `auth.tsx`, and `(tabs)/index.tsx`):
- `assets/branding/attendanceos-reference.mp4` (`3,551,243 B`)
- `assets/images/logo-glow.png` (`331,624 B`)
- `assets/images/tutorial-web.png` (`58,959 B`)
- `assets/images/splash-icon.png` (`9,304 B`)
- `assets/images/android-icon-background.png` (`17,549 B`)
- `assets/images/attendanceos-mark.svg` (`454 B`)
- `assets/images/expo-badge.png`, `expo-badge-white.png`, `expo-logo.png`, `react-logo.png`, `react-logo@2x.png`, `react-logo@3x.png`
- `assets/expo.icon/` (`icon.json`, `Assets/expo-symbol 2.svg`, `Assets/grid.png`)
- `assets/images/tabIcons/` (`explore*.png`, `home*.png`)

### Uninstalled Unused Dependencies
Executed `npm uninstall @expo/ui @react-native-community/netinfo expo-device expo-glass-effect expo-symbols expo-web-browser --offline`:
- Removed **6 unused direct packages** (7 total packages pruned from `node_modules`) while keeping required Expo Router, Reanimated, Worklets, Gesture Handler, and Firebase packages intact.

---

## 2. Performance Improvements (Before & After Measurements)

### Attendance Calculation Engine Optimization (`src/utils/attendanceCalculationEngine.ts`)
Previously, `buildEngineSessionsFromSchedule` called `buildDailySchedule(...)` inside every iteration of its `lookbackDays` loop (up to 366 days on Reports), repeatedly scanning `holidays`, `slots`, `exceptions`, and `attendanceRecords` per date, and performing linear `.find(...)` scans over `holidays` for every attendance record.
- Pre-indexed `activeSemesters`, `semesterById`, `holidaysByDate`, cohort-filtered `slotsByDay`, and `exceptionsByDate` once per call in `buildEngineSessionsFromSchedule` while keeping output parity identical.
- **20× 365-day benchmark (30 timetable slots, 800 attendance records, 12 holidays):**
  - **Before:** `442.92 ms` total (`22.15 ms` per call)
  - **After:** `37.45 ms` total (`1.87 ms` per call) — **~11.8× faster (91.5% reduction in CPU time)**

### Local Storage In-Memory Read Caching (`src/services/localDb.ts`)
Added an owner-scoped `stateCacheByOwner` `Map<string, AppPersistedState>` inside `localDb.ts`:
- `readStateRaw(ownerUid)` serves repeated reads (`loadLocalState` during hydration/sync counter refreshes) directly from memory after first load.
- Updated atomically inside `enqueueSerializedWrite` on `saveLocalState`, `replaceMergedLocalState`, and `markOutboxItemsCompleted`, and cleared cleanly in `clearOwnerLocalData`.

### React Native Rendering & List Stability
- `src/app/(tabs)/index.tsx`: Memoized `todaySchedule` and `recordStatusMap` with `useMemo`, and extracted stable `handlePressSubjectId` and `handleMarkClass` callbacks with `useCallback` so Dashboard `ClassAttendanceCard` rows avoid recomputing schedules or recreating closures on unrelated updates.
- `src/app/(tabs)/attendance.tsx`: Added stable `handlePressSubjectId` and `handleMarkClass` `useCallback` handlers.
- `src/components/attend/ClassAttendanceCard.tsx`: Wrapped in `React.memo` with backwards-compatible optional `onMarkItem` / `onPressSubjectId` props.
- `src/app/(tabs)/reports.tsx`: Extracted `ReportSubjectCard` and `ReportHistoryRow` wrapped in `React.memo` so opening the PDF preview or filter modals does not re-render up to 100 history rows and subject cards.

### Production Bundle Size & Asset Reduction (`npx expo export --platform android --platform web --clear`)
- **Before cleanup:** Android Hermes bytecode bundle `entry-8c82eedee4cad35c98b77e0cc3889cd6.hbc` **6.6 MB**, **93** bundled assets
- **After cleanup & hardening:** Android Hermes bytecode bundle `entry-fd8ae32bbdafcc25e823ec5e5ddbf9a2.hbc` **6.4 MB**, **90** bundled assets (`1,680` Android modules; `1,350` Web modules; Web `__common` chunk `2.5 MB`, `entry` chunk `1.1 MB`)

---

## 3. Bug Fixes & ESLint / Hook Hardening

1. **Hook ordering bug in `src/app/(tabs)/reports.tsx`:** Caught by ESLint (`react-hooks/rules-of-hooks`) when `handleOpenSubject` (`useCallback`) was declared below early `if (!isHydrated)` / `if (storageError)` returns. Moved `handleOpenSubject` above early returns and merged the duplicate `@/services/attendanceReportPdf` import (`import/no-duplicates`).
2. **Corrupted storage fail-safe in `src/services/localDb.ts`:** Previously `readStateRaw` passed `parseJsonSafe(...)` failures silently into `normalizeStateShape(null)`, which would return `EMPTY_APP_STATE` if persisted JSON ever became corrupted and risk overwriting saved attendance on the next write. Updated `readStateRaw` to throw an explicit corruption error on unparseable stored state (routing cleanly to the UI recovery banner in `AttendanceContext.tsx`), while logging structured `console.warn` diagnostics on auxiliary stores (`outbox`, `tombstones`, `watermarks`, `holidays`, `conflicts`, `conflictBackups`).
3. **Diagnostic logging on catch fallbacks:** Added explicit `console.warn` messages in `src/services/firestoreSyncService.ts`, `src/services/syncEngine.ts`, `src/services/pdfExportService.ts`, and `src/context/AttendanceContext.tsx` (`signOutCloud` deferred outbox flush) so recoverable fallbacks never fail silently without trace.

---

## 4. Data Safety & Security Verification

- **No user data deleted or reset:** No local storage keys or Firestore collections were wiped or altered.
- **UI & feature preservation:** Light Mode (`#285900` / clean white-green) and Dark Mode palettes, Holiday `NO CLASS` automation, PDF generation/sharing, Conflict Review/Resolution, and user-owned Firebase UID scoping remain intact.
- **Firestore Rules & Sync:** Verified owner-scoped rules (`firestore.rules` previously deployed on `attendanceos-bd3a1`), deterministic attendance document IDs, monotonic revision watermarks, and outbox retry durability remain unchanged.

---

## 5. Automated Testing & Build Results

All automated checks were executed after the final source edits:

| Check | Command | Result |
|---|---|---|
| TypeScript check | `npx tsc --noEmit` | **Passed** (`0` errors) |
| ESLint check | `npx eslint .` | **Passed** (`0` errors, `0` warnings) |
| Vitest unit suite | `npx vitest run` | **Passed** (`6` test files, `29/29` tests passed: `attendanceReportPdf.test.ts`, `attendanceCalculationEngine.test.ts`, `holidayEngine.test.ts`, `userDataIsolation.test.ts`, `localDbAndStorage.test.ts`, `startupFlow.test.ts`) |
| Node integration/logic suites | `node --import ./scripts/registerTsExtensionLoader.mjs --test scripts/authValidation.test.mjs scripts/dailySchedule.test.mjs scripts/syncEngine.test.mjs scripts/themePreference.test.mjs scripts/timetableParser.test.mjs` | **Passed** (`5` suites, `31/31` tests passed) |
| Expo Production Bundle Export | `npx expo export --platform android --platform web --clear` | **Passed** (`EXIT=0`, Android `.hbc`: `6.4 MB`, Web bundles: `15` chunks, Assets: `90`) |

Added new unit tests:
- `src/utils/attendanceCalculationEngine.test.ts`: Tests Theory/Practical/Overall calculations, `CANCELLED` & `NOT_MARKED` denominator exclusion, batch filtering (`P1` vs `P2`), academic holiday exclusion, weekly/monthly report filtering, and PDF HTML generation.
- `src/services/localDbAndStorage.test.ts`: Tests `localDb` in-memory cache hit/invalidation behavior, corrupt storage rejection without silent state wipe, and `buildBackupPayload` / `parseBackupJson` round-trip validation.

---

## 6. Remaining Items & Manual Verification Scope

- **Live physical Android / Expo Go interactive QA (`NOT TESTED` from CLI):** Visual rendering fidelity in Light/Dark modes, touch navigation across tabs, PDF native Android share sheet handoff, offline-to-online sync recovery on device, and splash transition timing require verification inside Expo Go / Android device (local Metro server is running on port `8082`).
- **Splash & gradient image footprint (`1.4 MB` asset):** `assets/branding/attendanceos-logo.png` remains `1,447,019 B` (`1.4 MB`) to avoid altering existing artwork fidelity; if APK/asset size reduction beyond code/template cleanup is desired later, re-compressing that PNG with lossless/WebP optimization would reduce bundled asset size by another ~1 MB.
