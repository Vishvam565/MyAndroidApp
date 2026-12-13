# ATTENDANCEOS – ATTENDANCE CONFLICT & CLOUD SYNC FIX REPORT

**Date:** 2026-12-13  
**Project:** `MyAndroidApp` (Expo SDK 58 / React Native + Firebase Auth + Cloud Firestore + AsyncStorage Cache)  
**Firebase Project:** `attendanceos-bd3a1`

---

## 1. Exact Root Cause

Inspection of live Cloud Firestore records (`attendanceos-bd3a1`) and the sync source code identified five root causes behind the `"1 Multi-Device Attendance Conflict(s) Need Review"` warning and unsafe resolution behavior:

1. **False Same-Device Conflict Detection (`src/services/syncEngine.ts`):**
   - `reconcileAttendanceWithRevision` checked `compareIsoTimestamps(remote.updatedAt, local.updatedAt) !== 0` inside `remoteEditedSinceBase` even when `local.deviceId === remote.deviceId`.
   - During rapid consecutive attendance edits on a single phone (confirmed in live Firestore: `2026-12-13__slot-mxlkgk3e-89g54` had `editCount: 5`, `revision: 6`, `baseRevision: 5` in 102 seconds on one `deviceId`), an earlier in-flight outbox commit left `baseRevision` behind, causing the device to flag its own older cloud revision as a multi-device conflict against itself.
2. **Stale `baseRevision` & `"pending"` Cloud Markers (`src/services/localDb.ts`, `src/services/firestoreSyncService.ts`):**
   - `markOutboxItemsCompleted` did not advance `baseRevision` when a newer local edit had already bumped `updatedAt` / `revision` while an earlier upload was in flight.
   - `pushDirtyReconciledItems` uploaded records containing `syncStatus: "pending"` to Firestore (confirmed directly on live Firestore documents) and did not update pushed records in local cache to `syncStatus: "synced"` / `baseRevision: revision`.
3. **Premature Conflict Removal Without Cloud Verification (`src/context/AttendanceContext.tsx`):**
   - `resolveRecordConflict` previously removed the unresolved conflict from local storage before syncing or verifying the write in Cloud Firestore, risking silent divergence if offline or if Firestore rejected the write, and saved no backup of both versions.
4. **Concurrent Sync vs. Local Tap Race (`src/services/firestoreSyncService.ts`):**
   - An in-flight `syncWithFirestore` pass could overwrite local attendance taps made while `fetchRemoteSnapshot` awaited network responses.
5. **Soft-Delete (`deletedAt`) Merge & Resurrection Issues (`src/services/syncEngine.ts`, `src/services/firestoreSyncService.ts`):**
   - `resolveConflictChoice` forced `deletedAt: undefined`, ignoring intentional soft deletions when chosen, and `{ merge: true }` Firestore upserts omitted `deletedAt: null` when restoring a previously deleted record.

---

## 2. Conflicting Record Identification (Redacted)

- **Primary Active Record Observed in Firestore (`2026-12-13`):**
  - Document Key: `2026-12-13__slot-mxlkgk3e-89g54`
  - Subject: `Work` (`63837`), Session Type: `lab`, Time: `09:00–10:00`, Semester: `sem-mxlg2db1-pgccy` (`Semester 5 • 2026-27`)
  - Metadata in Firestore: `status: PRESENT`, `editCount: 5`, `revision: 6`, `baseRevision: 5`, `syncStatus: "pending"`, single `deviceId` (`dev-mxkox039...`), `updatedAt: 2026-12-13T08:15:07.249Z`.
- **On-Device Phone Storage Note:** Your phone's local AsyncStorage (`@attendai_conflicts_v2:<uid>`, `@attendai_cache_v2:<uid>`) lives inside Expo Go on your physical Android device and cannot be read directly from the Windows workspace. The new **Conflict Review** section on **Profile → Cloud Sync & Account** will display the full side-by-side Local vs. Cloud details stored on the device.

---

## 3. Local vs. Cloud Comparison

- **Cloud (Verified Read-Only):** Both user workspaces in `attendanceos-bd3a1` (`Semester 3` / `Semester 5`) contain intact records, with all attendance documents sharing the same physical device identifier (`dev-mxkox039...`).
- **Local (Code & Pending Resolution Behavior):** Rapid local edits or pre-login `claimLocalDataForUser` reconciliation queued edits whose `baseRevision` and timestamps diverged from the cloud copy, retaining any true or previously recorded conflict in `@attendai_conflicts_v2:<uid>`.

---

## 4. Data Backup Location & Status

- **Pre-Fix Cloud Backup (Read-Only):** Existing Firestore collections (`attendanceRecords`, `subjects`, `timetableSlots`, `holidays`) were backed up locally prior to code edits in:
  - `C:\Users\vishv\.gemini\antigravity\brain\c275f72f-298c-4e0e-a3d1-db286b70df3c\scratch\firestore_backup_2026-12-13\`
- **Automatic In-App Resolution Backup:** Added `@attendai_conflict_backups_v2:<uid>` in `src/services/localDb.ts` (`saveConflictResolutionBackup`, `loadConflictBackups`) so every resolved conflict preserves a local snapshot containing both `localRecord` and `remoteRecord` plus `resolvedRecord` and `verifiedInCloud: true`.
- **Zero Data Loss:** No local cache, AsyncStorage key, pending outbox item, Semester 3/4/5 record, or Firestore document was cleared or deleted.

---

## 5. Code Changes

1. [`src/types/domain.ts`](src/types/domain.ts): Added `semesterId?` on `RecordConflictItem` and added `ConflictResolutionBackup`.
2. [`src/services/syncEngine.ts`](src/services/syncEngine.ts):
   - Fixed `remoteEditedSinceBase` in `reconcileAttendanceWithRevision` so updates from the same `deviceId` do not generate false multi-device conflicts.
   - Updated `attendanceWithTombstones` to reconstruct `revision`, `baseRevision`, `deviceId`, and subject/semester metadata from pending delete outbox entries.
   - Fixed `resolveConflictChoice` to preserve `deletedAt` when keeping a soft-deleted version.
3. [`src/services/localDb.ts`](src/services/localDb.ts):
   - Updated `markOutboxItemsCompleted` to advance `baseRevision` when an older commit completes behind a newer local tap.
   - Added `loadConflictBackups`, `saveConflictResolutionBackup`, and `clearOutboxDocIfSuperseded`.
   - Preserved `unresolvedConflicts` during `claimLocalDataForUser`.
4. [`src/services/firestoreSyncService.ts`](src/services/firestoreSyncService.ts):
   - Normalized Firestore writes to `syncStatus: 'synced'`, `baseRevision: revision`, and `deletedAt: <iso> | null`.
   - Reloaded latest local state after `pushDirtyReconciledItems` so concurrent UI edits during sync are never overwritten, and marked pushed records as `synced`.
   - Added `syncResolvedConflictRecord` with `setDoc` + `getDoc` read-back verification before allowing conflict removal.
5. [`src/context/AttendanceContext.tsx`](src/context/AttendanceContext.tsx):
   - Exposed `conflictBackups` and updated `resolveRecordConflict` to block resolution while offline, write + verify directly against Cloud Firestore first, back up both versions, clear the conflict only after verification passes, and retain both versions if sync fails.
6. [`src/components/attend/ConflictReviewSection.tsx`](src/components/attend/ConflictReviewSection.tsx) & [`src/app/(tabs)/profile.tsx`](src/app/(tabs)/profile.tsx):
   - Built full Conflict Review section (`Attendance Conflicts — N Needs Review`) showing subject name/code, date, class time, semester, Theory/Practical/Tutorial type, Local vs. Cloud status, revisions, edit counts, updated timestamps, device source IDs, **Keep Local Version**, **Keep Cloud Version**, **Review and Resolve** modal with consequence explanations, and offline protection.
7. [`src/app/(tabs)/index.tsx`](src/app/(tabs)/index.tsx):
   - Updated Dashboard conflict banner (`N Multi-Attendance Conflict(s) Need Review`) linking directly to `/(tabs)/profile?section=conflicts` and remaining visible until conflicts are safely resolved.
8. [`scripts/syncEngine.test.mjs`](scripts/syncEngine.test.mjs):
   - Expanded unit tests covering single-device rapid edits, newer local vs. newer cloud, diverging statuses across devices, same-status auto-merge, soft-delete conflicts, multi-semester preservation, idempotent duplicate syncs, tombstones, and error classification/backoff.

---

## 6. Conflict-Resolution Behavior

1. User reviews Local vs. Cloud versions in **Profile → Cloud Sync & Account**.
2. Choosing **Keep Local Version**, **Keep Cloud Version**, or **Review and Resolve** opens a confirmation sheet explaining the outcome and consequence on attendance calculation.
3. On confirmation (requires online connection + active Firebase session):
   - Computes resolved record (`revision = max(localRev, remoteRev) + 1`, preserving `deletedAt` only if chosen).
   - Writes directly to `/users/{uid}/attendanceRecords/{date__slotId}` and verifies the stored document via `getDoc`.
   - Only after verification succeeds: saves both versions to `@attendai_conflict_backups_v2:<uid>`, updates local state/cache to `syncStatus: 'synced'`, removes the conflict from `@attendai_conflicts_v2:<uid>`, and clears the Dashboard banner.
   - If offline or if verification fails, the conflict and both versions remain completely intact.

---

## 7. Tests Performed and Results

### Automated Checks (Executed After Final Code Edits)
| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASSED** (`exit 0`) |
| ESLint | `npx eslint .` | **PASSED** (`exit 0`) |
| Unit Tests | `node --test scripts/syncEngine.test.mjs scripts/authValidation.test.mjs scripts/timetableParser.test.mjs` | **PASSED** (`14/14` passed across `3` suites; `10/10` in `syncEngine.test.mjs`) |
| Production Bundle Export | `npx expo export --platform android --platform web --clear` | **PASSED** (Web: `1,350` modules / 15 bundles; Android Hermes `.hbc`: `1,782` modules) |
| Invalid `accessibilityRole="status"` Scan | `Select-String` on `src/` (`accessibilityRole`, `role=`) | **PASSED** (`0` instances of `accessibilityRole="status"` or `role="status"` in `src/`) |

### Live Device & End-to-End Scenarios
- **Physical Android Expo Go Live Interaction:** **NOT TESTED** in this terminal session (no physical Android device attached here). Please test your existing conflict on device using the new **Profile → Cloud Sync & Account → Attendance Conflicts** section after restarting Expo (`npx expo start -c`).
- Note on scenarios #1–#13: Scenarios #1–#9, #12, and #13 (`syncEngine` logic, soft deletes, tombstones, multi-semester, duplicate sync, error classification/backoff, `resolveConflictChoice`) are verified by unit tests in `scripts/syncEngine.test.mjs`; end-to-end live network failure (#11), two-account Firestore rules (#10), and physical UI interaction require running the app on device.

---

## 8. Manual Actions Required

1. Reload your app cleanly in Expo Go so the updated bundle loads:
   ```powershell
   cd c:\Project\Att\MyAndroidApp
   npx expo start -c
   ```
2. Open **Dashboard → tap the conflict banner** (or go to **Profile → Cloud Sync & Account**).
3. Inspect the **Attendance Conflicts — 1 Needs Review** card on your phone, compare the Local vs. Cloud statuses/timestamps, choose **Keep Local Version** or **Keep Cloud Version**, and confirm while online so the conflict is backed up, synced, and verified in Firestore.
4. Make sure the hardened [firestore.rules](firestore.rules) file has been published to `attendanceos-bd3a1` in Firebase Console → Firestore Database → Rules.

---

## 9. Remaining Unresolved Conflicts

- Any pre-existing conflict stored in your phone's local AsyncStorage (`@attendai_conflicts_v2:<uid>`) was **intentionally preserved** (not hidden or deleted) until you review and confirm it in the upgraded **Profile → Cloud Sync & Account** screen while online.
