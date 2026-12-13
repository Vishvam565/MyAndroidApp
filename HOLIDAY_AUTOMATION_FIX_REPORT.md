# AttendanceOS — Automatic Holiday Marking & Schedule Restoration Report

## 1. Root Cause of Existing Holiday Issues

Inspection of the existing AttendanceOS codebase uncovered five concrete gaps in holiday handling:

1. **No Automatic Class/Lab `CANCELLED` ("No Class") Marking (`src/context/AttendanceContext.tsx`)**:
   - `toggleHoliday` previously only added or removed an `AcademicHoliday` entry in `state.holidays` without identifying scheduled theory or practical/lab slots on that date or writing `CANCELLED` (`No Class`) records into `attendanceRecords`.
2. **Schedule Engine Hid Scheduled Sessions (`src/utils/scheduleEngine.ts`)**:
   - When a holiday existed on a date, `buildDailySchedule()` returned `items: []` and `classes: []`, preventing Dashboard (`Today's Schedule`) and Attendance views from showing the scheduled theory and practical/lab sessions marked as `NO CLASS`.
   - `buildDailySchedule()` also matched holidays without filtering out soft-deleted entries (`deletedAt`) or scoping to the semester covering the target date.
3. **Attendance Calculation Could Still Count Pre-Holiday Marks (`src/utils/attendanceCalculationEngine.ts`)**:
   - `buildEngineSessionsFromSchedule()` pushed `attendanceRecords` before checking `summary.holiday`, so any class already marked `PRESENT` or `ABSENT` before marking a holiday would still count toward attendance percentages unless updated/excluded.
4. **No Pre-Holiday Attendance Backup or Safe Restoration**:
   - Toggling a holiday had no snapshot backup of prior `PRESENT`/`ABSENT` attendance records and no confirmation prompt, risking silent loss of manual attendance when marking or removing a holiday.
5. **Missing Holiday Management, Duplicate Protection, & Firestore Tombstone Cleanup (`src/services/localDb.ts`, `src/services/syncEngine.ts`, `src/services/firestoreSyncService.ts`)**:
   - Holidays used random IDs (`makeId("hol")`), allowing duplicate holiday documents for the same date across devices.
   - `saveLocalState` cleared reactivated tombstones for `attendanceRecords` but not `holidays`.
   - Active documents synced to Firestore wrote `deletedAt: null` instead of `deleteField()`, which could fail `firestore.rules` `!('deletedAt' in data)` checks upon reactivation.

---

## 2. Files Changed

- **[`src/utils/holidayEngine.ts`](src/utils/holidayEngine.ts)** *(new)*: Pure holiday automation, deterministic holiday IDs, semester/cohort/batch slot discovery, pre-holiday backup snapshots, safe holiday application (`applyHolidayToState`), editing/date-moving (`editHolidayInState`), restoration (`removeHolidayFromState`), and automatic reconciliation for pre-existing or synced holidays (`reconcileExistingHolidaysToState`).
- **[`src/types/domain.ts`](src/types/domain.ts)**: Added optional `revision?: number` on `AcademicHoliday` (matching `firestore.rules` `validHoliday`).
- **[`src/utils/scheduleEngine.ts`](src/utils/scheduleEngine.ts)**: Updated `buildDailySchedule()` to filter active/semester-scoped holidays via `getApplicableHolidayForDate()` and emit all scheduled Theory, Practical/Lab, Tutorial, and Extra classes on a holiday as `status: "cancelled"` (`NO CLASS`) with `noClassReason: "holiday"`.
- **[`src/utils/attendanceCalculationEngine.ts`](src/utils/attendanceCalculationEngine.ts)**: Updated `buildEngineSessionsFromSchedule()` so any attendance record on an active holiday date is excluded from `PRESENT`/`ABSENT` denominator calculations (`status: "CANCELLED"`).
- **[`src/services/localDb.ts`](src/services/localDb.ts)**: Added per-owner `@attendai_holiday_snapshots_v1:<ownerUid>` persistence (`loadHolidaySnapshots`, `saveHolidaySnapshots`), active holiday deduplication in `normalizeStateShape()`, holiday tombstone cleanup on reactivation in `saveLocalState()`, and guest-to-cloud snapshot migration in `claimLocalDataForUser()`.
- **[`src/services/syncEngine.ts`](src/services/syncEngine.ts)**: Added active holiday deduplication by `(semesterId, date)` inside `reconcileStateSnapshots()`.
- **[`src/services/firestoreSyncService.ts`](src/services/firestoreSyncService.ts)**: Switched active/restored `deletedAt` writes to `deleteField()` (matching `firestore.rules`) and ensured non-attendance batch writes always include a valid integer `revision >= 1`.
- **[`src/context/AttendanceContext.tsx`](src/context/AttendanceContext.tsx)**: Wired `previewHoliday`, `markHoliday`, `editHoliday`, `removeHoliday`, updated `toggleHoliday`, and synchronized `holidaySnapshotsRef` across auth hydration, demo mode boundaries, and sync.
- **[`src/components/attend/ClassAttendanceCard.tsx`](src/components/attend/ClassAttendanceCard.tsx)**: Added `isHoliday?: boolean` prop so holiday sessions clearly show the `NO CLASS` badge.
- **[`src/components/attend/HolidayModal.tsx`](src/components/attend/HolidayModal.tsx)** *(new)*: Modal to mark past/future holidays with live Theory & Practical/Lab preview, existing-attendance backup notice, confirmation prompt, view all marked holidays, edit holiday title/date, and remove holidays with safe restoration.
- **[`src/app/(tabs)/attendance.tsx`](src/app/(tabs)/attendance.tsx)**: Added confirmation prompt (`"Mark this date as a holiday? All scheduled theory and practical classes for this date will be marked No Class."`), `"Holidays"` modal trigger, holiday banner card, and full `NO CLASS` class list rendering when a holiday is active; passed `semesters: state.semesters` into `buildDailySchedule()`.
- **[`src/app/(tabs)/index.tsx`](src/app/(tabs)/index.tsx)**: Added Dashboard Holiday indicator card (`"Manage"` action opening `HolidayModal`) and rendered all scheduled Theory & Practical/Lab sessions with `NO CLASS` on holiday dates.
- **[`src/app/(tabs)/timetable.tsx`](src/app/(tabs)/timetable.tsx)**: Added `"Holidays"` chip button and weekday-specific holiday indicator banner linking to `HolidayModal`.
- **[`src/utils/holidayEngine.test.ts`](src/utils/holidayEngine.test.ts)** *(new)*: Unit and reconciliation test suite covering all 9 holiday edge cases.

---

## 3. Holiday Implementation Details

- **Confirmation Flow**: Selecting **Mark Holiday** on any past, current, or future date previews matching Theory and Practical/Lab sessions for the logged-in student's semester, division, and batch, then prompts:
  > `"Mark this date as a holiday? All scheduled theory and practical classes for this date will be marked No Class."`
  If any matching session already has `PRESENT` or `ABSENT` attendance recorded, the prompt explicitly notes that prior statuses will be backed up and restored upon holiday removal.
- **Automatic Session Marking**: `applyHolidayToState()` identifies every verified `lecture`/`theory`, `lab`/`practical`, `tutorial`, and `"extra"` session matching the date's weekday, semester date bounds, student `division`, and `batch`. It leaves the weekly timetable (`state.slots`) untouched and writes `status: "CANCELLED"` (`NO CLASS`) attendance records using deterministic IDs (`date__slotId__code`) and monotonic revisions.
- **Safe Editing & Cancellation**:
  - **Edit**: Updating a holiday's title updates both `AcademicHoliday` and the `"Holiday: <title>"` note on holiday-created `CANCELLED` records. Moving a holiday's date safely cancels the old date and applies the new date atomically.
  - **Cancel / Remove**: `removeHolidayFromState()` removes the `AcademicHoliday` (generating a synced delete tombstone) and uses the backed-up `HolidayAttendanceSnapshot` to restore any pre-holiday `PRESENT`/`ABSENT` records while reverting previously unmarked (`NOT_MARKED`) holiday sessions back to `NOT_MARKED` via soft-delete watermarks.

---

## 4. Firebase Synchronization & Rules Compatibility

- **Schema Compliance**: `AcademicHoliday` uses deterministic IDs (`hol_<semesterId>_<dateISO>`) and keeps the exact fields permitted by `validHoliday` in `firestore.rules` (`id`, `semesterId`, `date`, `title`, `createdAt`, `updatedAt`, `revision`, `deletedAt`, `ownerUid`, `deviceId`, `cloudSyncedAt`).
- **Offline Outbox & Multi-Device Sync**: Offline holiday marks, edits, and removals write to AsyncStorage (`@attendai_cache_v2:<uid>`, `@attendai_holiday_snapshots_v1:<uid>`) and queue into the outbox (`@attendai_outbox_v2:<uid>`), flushing automatically via `syncWithFirestore()` when online.
- **Attendance Records Schema Compliance**: Holiday-marked `NO CLASS` attendance records store `status: "CANCELLED"`, which matches `validAttendance` in `firestore.rules` (`['PRESENT', 'ABSENT', 'CANCELLED', 'NOT_MARKED']`) and displays as `NO CLASS` in the UI.
- **Note**: Existing `firestore.rules` was **not** deployed or modified during this change.

---

## 5. Attendance Calculation Verification

- `calculateAttendanceMetrics()` computes `Attendance Percentage = Present / (Present + Absent) * 100`, excluding `CANCELLED` (`NO CLASS`) and `NOT_MARKED`.
- `buildEngineSessionsFromSchedule()` excludes unrecorded slots on holiday dates (`if (summary.holiday) continue;`) and forces any attendance record falling on an active holiday date to evaluate as `CANCELLED` in the calculation engine so holiday classes are never counted as Present or Absent.
- Attendance records for all other dates remain completely untouched.

---

## 6. Automated Test & Build Results

Executed after the final edit:

- `npx tsc --noEmit`: **PASSED** (0 errors)
- `npx eslint .`: **PASSED** (0 errors, 0 warnings)
- `npx vitest run`: **PASSED** (**19/19** tests passed across 3 files):
  - `src/utils/holidayEngine.test.ts`: **7/7 passed** (theory + lab batch isolation, theory-only & lab-only days, zero-class day, prior `PRESENT`/`ABSENT` backup + exclusion + restoration without touching other dates, title edit & date move, offline sync deduplication & semester isolation, and pre-existing/synced holiday backfill)
  - `src/services/attendanceReportPdf.test.ts`: **5/5 passed**
  - `src/utils/startupFlow.test.ts`: **7/7 passed**
- `node --test scripts/syncEngine.test.mjs scripts/authValidation.test.mjs`: **PASSED** (**16/16** tests passed across 2 suites)
- `npx expo export --platform android --platform web --output-dir .expo-verify-holiday`: **PASSED** (Web bundle: 1353 modules; Android bundle: 1785 modules; temporary output removed)

*(Note: Physical Android Expo Go interaction and live Firebase network sync remain to be exercised interactively on your device.)*
