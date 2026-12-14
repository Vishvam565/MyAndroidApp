# AttendanceOS

**AttendanceOS** is a student attendance, timetable, and academic progress tracking application built with **Expo React Native**, **TypeScript**, **Firebase Authentication**, and **Cloud Firestore** (with offline-first local storage). It helps students organize Theory and Practical/Lab schedules filtered by division and batch, track daily attendance, mark academic holidays safely, monitor target percentages, receive in-app notifications, and export semester PDF reports.

---

## Table of Contents

1. [Project Title – AttendanceOS](#project-title--attendanceos)
2. [Project Overview](#project-overview)
3. [Project Objectives](#project-objectives)
4. [Key Features](#key-features)
5. [Application Modules](#application-modules)
6. [Technology Stack](#technology-stack)
7. [Project Architecture](#project-architecture)
8. [Directory Structure](#directory-structure)
9. [Installation Requirements](#installation-requirements)
10. [Local Development Setup](#local-development-setup)
11. [Environment Variables](#environment-variables)
12. [Firebase Configuration](#firebase-configuration)
13. [Authentication Setup](#authentication-setup)
14. [Database Architecture](#database-architecture)
15. [Offline Functionality](#offline-functionality)
16. [Timetable Management](#timetable-management)
17. [Attendance Calculation Logic](#attendance-calculation-logic)
18. [Theory and Practical Attendance](#theory-and-practical-attendance)
19. [Notification System](#notification-system)
20. [Light and Dark Themes](#light-and-dark-themes)
21. [Reports and Export Functionality](#reports-and-export-functionality)
22. [Backup and Restore](#backup-and-restore)
23. [Testing Instructions](#testing-instructions)
24. [Android Build Instructions](#android-build-instructions)
25. [Git and GitHub Workflow](#git-and-github-workflow)
26. [Troubleshooting](#troubleshooting)
27. [Security Considerations](#security-considerations)
28. [Project Roadmap](#project-roadmap)
29. [Contribution Guidelines](#contribution-guidelines)
30. [License](#license)

---

## 1. Project Title – AttendanceOS

- **App Name**: `AttendanceOS` (`myandroidapp`, scheme `myandroidapp`, slug `attendanceos`)
- **Version**: `1.0.0`
- **Primary Platforms**: Android (Expo Go / native Android build) and Web (`expo export` single-page output)

---

## 2. Project Overview

AttendanceOS operates **offline-first** on the student's device using `AsyncStorage` caches and an outbox queue, optionally synchronizing user-owned records with **Firebase Authentication** and **Cloud Firestore**. Students can use the app fully in local-only offline mode (**Continue Offline**) or sign in to synchronize records across devices with revision tracking and conflict resolution.

Only user-entered, user-imported, or user-marked data is displayed—no hardcoded dummy timetables or placeholder subjects are injected into active student views.

---

## 3. Project Objectives

- Provide accurate, separate tracking for **Theory**, **Practical/Lab**, and **Tutorial** sessions.
- Filter daily schedules accurately by the student's **Division** and **Batch** (including alphanumeric cohorts such as `4P1`, `P1`, and multi-batch labs like `P1/P2`).
- Protect user attendance history across offline usage, device restarts, holiday toggling, and multi-device sync conflicts.
- Deliver instant bunk-budget and recovery insights (`safeBunks` and `classesNeededToRecover`) against configurable attendance targets.
- Generate clean, branded PDF semester attendance reports directly on-device.

---

## 4. Key Features

| Area | Implemented Capabilities |
|---|---|
| **Onboarding & Auth** | Welcome screen (`Sign In`, `Create Account`, `Continue Offline`), Academic Profile setup (`Save & Go to Dashboard`), Email/Password auth & password reset via Firebase Auth |
| **Dashboard (`Home`)** | Overall, Theory, and Practical/Lab percentages, Present/Absent/Cancelled/Pending counts, low-attendance warnings, Cloud Sync banner, and Today's Schedule |
| **Timetable** | Weekday chips (`Mon`–`Sun`), Division & Batch filter pills, manual **Add Slot**, slot deletion, **Import Timetable** text parser, and Holiday view |
| **Attendance** | Date navigation (`<`, `>`, `Jump to Today`), 1-tap `Present`, `Absent`, `No Class` debounced marking, **Holidays** & **Mark/Remove Holiday** |
| **Subject Details** | Subject-level Overall / Theory / Practical breakdown, custom target threshold stepper (`-5%` / `+5%`, clamped `50%`–`95%`), and subject deletion |
| **Reports & PDF** | Overall & subject-wise breakdown cards, **Preview PDF** and **Share PDF** generated via `expo-print` and `expo-sharing` |
| **Notification Center** | Header bell with unread badge, category filter chips, mark single/all read, delete, clear all, safe route navigation, and per-category preferences |
| **Sync & Backup** | Outbox queue with retry/backoff, conflict detection & resolution backups, offline merge on sign-in (`claimLocalDataForUser`), JSON backup export/restore |
| **Theming** | Full Light Mode and Dark Mode across all tabs, modals, and screens, persisted locally |

---

## 5. Application Modules

| Route / File | Purpose |
|---|---|
| `src/app/_layout.tsx` | Root Stack navigator, animated splash overlay, startup redirect guard, ThemeProvider |
| `src/app/onboarding.tsx` | Welcome options and Student Academic Profile form |
| `src/app/auth.tsx` | Firebase Email/Password sign-in, account creation, and password reset |
| `src/app/(tabs)/_layout.tsx` | Floating bottom tab bar and header actions (`HeaderActions`: Notification bell + Theme toggle) |
| `src/app/(tabs)/index.tsx` | Home Dashboard (attendance summary, warnings, today's schedule) |
| `src/app/(tabs)/timetable.tsx` | Weekly Timetable viewer, cohort filters, manual Add Slot, Holidays |
| `src/app/(tabs)/attendance.tsx` | Date-based attendance marking and date-level Holiday management |
| `src/app/(tabs)/reports.tsx` | Overall & Subject breakdown summary and PDF preview/share |
| `src/app/(tabs)/profile.tsx` | Profile editing, Cloud Sync & Account, Conflict Review, Preferences, Notification Preferences, JSON Backup/Restore |
| `src/app/timetable-import.tsx` | Timetable text parser with editable review cards (`Batch`, `Division`, `Room`, `Session Type`) |
| `src/app/subject/[id].tsx` | Subject Details and custom attendance target threshold controls |
| `src/app/notifications.tsx` | Dedicated Notification Center with filters, read/unread state, and safe route navigation |

---

## 6. Technology Stack

- **Framework**: Expo (`~58.1.3`), Expo Router (`~58.1.0`), React (`19.3.0`), React Native (`0.88.2`)
- **Language**: TypeScript (`~6.0.3`, `strict: true`), React Compiler enabled in `app.json`
- **Backend & Cloud**: Firebase JS SDK (`^13.5.0`) — Firebase Authentication & Cloud Firestore
- **Local Storage & Networking**: `@react-native-async-storage/async-storage` (`2.2.0`), `expo-network` (`~58.0.6`)
- **PDF & File Utilities**: `expo-print` (`~58.0.9`), `expo-sharing` (`~58.0.24`), `expo-file-system` (`~58.0.18`)
- **UI & Animations**: `@expo/vector-icons`, `react-native-reanimated`, `react-native-gesture-handler`, `react-native-safe-area-context`, `expo-image`
- **Testing & Linting**: Vitest (`^5.1.2`), Node built-in test runner (`node --test`), `@firebase/rules-unit-testing` (`^6.0.0`), ESLint (`^9.39.5` + `eslint-config-expo`)

---

## 7. Project Architecture

```text
Screens (src/app/)
   │
   ├── AttendanceContext (src/context/AttendanceContext.tsx)
   │      ├── Pure Engines (src/utils/ & src/services/)
   │      │     ├── scheduleEngine.ts              (cohort matching, daily timeline, breaks)
   │      │     ├── attendanceCalculationEngine.ts (overall/theory/practical % & recovery)
   │      │     ├── holidayEngine.ts               (holiday snapshot backup/restore)
   │      │     ├── timetableParser.ts             (text extraction & batch detection)
   │      │     ├── notificationEngine.ts          (in-app notification rules & deduplication)
   │      │     └── syncEngine.ts                  (monotonic revisions, conflict resolution)
   │      │
   │      ├── Local Persistence (src/services/localDb.ts -> AsyncStorage)
   │      │     ├── Owner-scoped state, outbox, tombstones, watermarks, backups
   │      │     └── Owner-scoped notifications & notification preferences
   │      │
   │      └── Cloud Layer (src/config/firebase.ts, authService.ts, firestoreSyncService.ts)
   │            ├── Firebase Auth (AsyncStorage persistence on native)
   │            └── Cloud Firestore (/users/{userId}/...) enforced by firestore.rules
```

---

## 8. Directory Structure

```text
MyAndroidApp/
├── assets/
│   ├── branding/attendanceos-logo.png
│   └── images/                      # App icons, splash & gradient assets
├── scripts/
│   ├── authValidation.test.mjs
│   ├── dailySchedule.test.mjs
│   ├── firestoreRules.test.mjs      # Emulator tests for firestore.rules
│   ├── notificationCenter.test.mjs
│   ├── registerTsExtensionLoader.mjs
│   ├── syncEngine.test.mjs
│   ├── themePreference.test.mjs
│   └── timetableParser.test.mjs
├── src/
│   ├── app/                         # Expo Router pages & tab routes
│   ├── components/                  # HeaderActions, ThemeToggleButton, attend/* UI components
│   ├── config/firebase.ts           # Env-driven Firebase initialization
│   ├── constants/                   # App defaults & Light/Dark palettes
│   ├── context/AttendanceContext.tsx
│   ├── services/                    # Local DB, sync engine, PDF, notifications, auth
│   ├── types/domain.ts              # Core TypeScript domain contracts
│   └── utils/                       # Schedule, calculation, holiday, validation engines
├── .env.example                     # Firebase client env variable template (blank values)
├── .firebaserc                      # Firebase project alias (attendanceos-bd3a1)
├── app.json                         # Expo app configuration
├── eslint.config.js                 # ESLint flat config (ignores attendance-pwa/**)
├── firebase.json                    # Firestore rules & index config
├── firebase.rules-test.json         # Local Firestore emulator config (port 8085)
├── firestore.indexes.json
├── firestore.rules                  # Strict ownerUid & schema validation rules
├── package.json
├── tsconfig.json                    # Strict TypeScript config (excludes attendance-pwa)
└── vitest.config.mts
```

*(Note: `attendance-pwa/` in the repository is a separate archived Vite/PWA folder excluded from both `tsconfig.json` and `eslint.config.js`.)*

---

## 9. Installation Requirements

- **Node.js**: LTS or newer (with npm)
- **Expo CLI**: Run via `npx expo ...` (bundled locally in dependencies)
- **Android Testing**: Physical Android device with **Expo Go** or Android Emulator (Android Studio)
- **Optional (Firestore Rule Tests)**: Java JDK + Firebase CLI (`firebase-tools`) for running local Firestore Emulator

---

## 10. Local Development Setup

```bash
# 1. Enter the Expo application root
cd MyAndroidApp

# 2. Install dependencies
npm install

# 3. Create your local environment file from the template (optional for offline-only mode)
cp .env.example .env.local

# 4. Start Metro bundler with cleared cache
npx expo start -c
```

Available start scripts from `package.json`:

- `npm start` — Start Expo dev server
- `npm run android` — Open on connected Android emulator/device
- `npm run web` — Open web build in browser

---

## 11. Environment Variables

Client configuration uses Expo public environment variables in `.env.local` (ignored by `.gitignore`). See [.env.example](file:///c:/Project/Att/MyAndroidApp/.env.example):

```env
EXPO_PUBLIC_FIREBASE_API_KEY=
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=
EXPO_PUBLIC_FIREBASE_PROJECT_ID=
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
EXPO_PUBLIC_FIREBASE_APP_ID=
EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID=
```

- **Offline Mode**: If `.env.local` values are left blank, `isFirebaseConfigured()` returns `false` and the app runs cleanly in offline local-only mode without crashing.
- **Never commit `.env.local`** or place secrets directly in source files.

---

## 12. Firebase Configuration

- **Project Config**: `.firebaserc` targets `attendanceos-bd3a1`, and `firebase.json` points to `firestore.rules` and `firestore.indexes.json` (database `(default)`, location `nam5`).
- **SDK Setup (`src/config/firebase.ts`)**:
  - Uses `initializeAuth` with `getReactNativePersistence(AsyncStorage)` on iOS/Android and `getAuth` on Web.
  - Uses `initializeFirestore(app, { experimentalAutoDetectLongPolling: true })` on native to avoid stalled listeners on mobile networks.

---

## 13. Authentication Setup

1. Enable **Email/Password** sign-in in the Firebase Console (`Authentication → Sign-in method`).
2. Populate `.env.local` with your Firebase Web SDK keys.
3. Users can **Sign In**, **Create Account**, **Reset Password**, or choose **Continue Offline**:
   - **Continue Offline**: All features work locally under `LOCAL_OWNER_UID = "local"`.
   - **Later Sign-In**: `claimLocalDataForUser` safely merges pre-login local data, holiday snapshots, and notifications into the authenticated user's account and queues cloud sync.

---

## 14. Database Architecture

Each authenticated user's cloud data is strictly isolated under `/users/{userId}` in Firestore:

| Path / Storage Key | Purpose |
|---|---|
| `/users/{userId}/meta/profile` | Student Academic Profile (`collegeName`, `department`, `semester`, `division`, `batch`, `defaultTargetPercentage`) |
| `/users/{userId}/meta/settings` | User settings (`theme`, `splitTheoryPractical`, `lowAttendanceAlerts`, `updatedAt`, `revision`) |
| `/users/{userId}/semesters/{id}` | Academic semester definitions & active date range |
| `/users/{userId}/subjects/{id}` | Subject codes, names, colors, target %, instructor |
| `/users/{userId}/timetableSlots/{id}` | Weekly class slots (`dayOfWeek`, `startTime`, `endTime`, `slotType`, `division`, `batch`, `isVerified`) |
| `/users/{userId}/attendanceRecords/{id}` | Deterministic slot attendance (`PRESENT`, `ABSENT`, `CANCELLED`, soft-deletes via `deletedAt`) |
| `/users/{userId}/holidays/{id}` | Academic holiday dates and titles |
| `/users/{userId}/exceptions/{id}` | Single-date cancelled, rescheduled, or extra sessions |
| Local `AsyncStorage` (`@attendai_*`) | Owner-scoped offline cache, outbox, tombstones, watermarks, conflict backups, notifications, and preferences |

---

## 15. Offline Functionality

- Every local edit updates `AsyncStorage` immediately via serialized slot queues (`enqueueSlotWrite`).
- Pending changes are queued in `@attendai_outbox_v2:<uid>` with retry tracking, transient exponential backoff, and permanent-error detection so failed cloud writes do not discard local records.
- `syncEngine.ts` tracks `revision`, `baseRevision`, `lastSyncedRev`, `deviceId`, and `deletedAt` tombstones:
  - Same-device rapid edits fast-forward cleanly without false conflicts.
  - True multi-device concurrent edits surface in **Profile → Conflict Review** with local & cloud audit backups before resolution.

---

## 16. Timetable Management

- **Import Timetable (`src/app/timetable-import.tsx`)**: Parses pasted college timetable text via `timetableParser.ts` (days, 12h/24h ranges, subject codes/names, rooms, divisions, alphanumeric batches like `4P1`, multi-batches like `P1/P2`, and theory/practical/tutorial types), highlights rows needing review, validates overlaps (`timetableValidation.ts`), and commits verified slots.
- **Weekly Timetable (`src/app/(tabs)/timetable.tsx`)**: Weekday selector with dynamic slot counts, Division & Batch filter chips, manual **Add Slot**, and slot deletion.
- **Academic Holidays (`src/utils/holidayEngine.ts`)**: Marking a date as a holiday marks all applicable Theory and Practical/Lab sessions `CANCELLED` (`No Class`), backs up any previously recorded statuses in `holidaySnapshots`, and restores them cleanly if the holiday is removed.

---

## 17. Attendance Calculation Logic

Implemented in `src/utils/attendanceCalculationEngine.ts`:

$$\text{Attendance \%} = \frac{\text{Present}}{\text{Present} + \text{Absent}} \times 100$$

- **Included in denominator**: `PRESENT` and `ABSENT` sessions (`totalEligibleSessions`).
- **Excluded from denominator**: `CANCELLED` (including holidays) and `NOT_MARKED` (pending) sessions.
- **Bunk & Recovery Insights**:
  - When on track ($\text{percentage} \ge \text{target}$): computes `safeBunks = floor(present / (target / 100) - total)`.
  - When below target: computes `classesNeededToRecover = ceil(((target / 100) * total - present) / (1 - target / 100))`.

---

## 18. Theory and Practical Attendance

- `normalizeSlotType` maps `"lab"`, `"practical"`, `"pr"`, and `"workshop"` to `"lab"` (`isPracticalSession`), `"tutorial"`/`"tut"` to `"tutorial"`, and lectures to `"lecture"`.
- Cohort matching (`slotMatchesCohortFilter`) matches student division and batch (including `4P1` ↔ `P1` and `P1/P2` multi-batch labs) while excluding mismatched cohorts (`P2`, `4P2`, `3P1`, other divisions).
- Dashboard and Subject Details display **Overall**, **Theory**, and **Practical / Lab** metrics independently.

---

## 19. Notification System

- **In-App Notification Center (`src/app/notifications.tsx`)**: Accessible from the header bell icon (`HeaderActions.tsx`) with dynamic unread count badge (hidden when `0`).
- **Categories**: `Attendance`, `Timetable`, `Practical/Lab`, `Reminders`, `Data Synchronization`, `Account and Security`, `App Updates`, and `System Messages`.
- **Genuine Automatic Triggers (`notificationEngine.ts`)**:
  - Daily schedule readiness when active classes exist today.
  - Upcoming class/practical alerts (when `minutesUntilStart <= 15`) and unmarked ended class alerts.
  - Below-target warnings and target-recovered alerts.
  - Event notifications for attendance marks, slot/holiday changes, sync completion/failures, online/offline transitions, auth events, and backup actions.
- **Preferences**: 6 per-category switches in **Profile → Notification Preferences**, stored locally per `ownerUid`. *(Native OS push scheduling via `expo-notifications` is not currently installed; notifications run natively in-app offline and online.)*

---

## 20. Light and Dark Themes

- Defined in `src/constants/palette.ts` (`PALETTE` light theme and `DARK_PALETTE` dark theme) with semantic colors (`background`, `card`, `cardMuted`, `border`, `text`, `textSecondary`, `primary`, `success`, `warning`, `danger`, `hero`, etc.).
- Accessible via `useAppPalette()` and toggled from `ThemeToggleButton` in tab and root headers, persisted under `@attendanceos_theme_preference_v1`.

---

## 21. Reports and Export Functionality

- **Reports Tab (`src/app/(tabs)/reports.tsx`)**: Shows Overall Attendance %, Present/Absent/Cancelled/Not Marked counters, Theory vs Practical breakdown, and Subject breakdown cards.
- **PDF Export (`attendanceReportPdf.ts`, `pdfExportService.ts`, `AttendancePdfExportModal.tsx`)**: Generates HTML/PDF semester attendance reports via `expo-print` and opens in-app PDF preview, save, or native share (`expo-sharing`) without external branding.

---

## 22. Backup and Restore

Available under **Profile → Backup & Data**:

- **Export JSON Backup**: Serializes profile, semesters, subjects, timetable slots, attendance records, holidays, exceptions, and settings into `attendanceos-backup` JSON and shares via React Native `Share`.
- **Restore from JSON Backup**: Validates payload structure via `parseBackupJson` and safely restores app state.

---

## 23. Testing Instructions

Run all automated checks from `MyAndroidApp/`:

```bash
# TypeScript type check
npx tsc --noEmit -p tsconfig.json

# ESLint check
npm run lint

# Vitest unit tests + Node integration/engine tests
npm test

# PDF report tests only
npm run test:reports

# Firestore security rules tests (requires Firebase CLI + Java emulator)
npm run test:firestore-rules
```

---

## 24. Android Build Instructions

Verify Expo Metro bundles compile cleanly for Android and Web:

```bash
# Production JS/Hermes bundle export check
npx expo export --platform android --platform web --clear
```

To build a standalone APK/AAB for Android distribution, configure EAS CLI (`npx eas-cli build -p android`) or generate native folders (`npx expo prebuild --platform android`).

---

## 25. Git and GitHub Workflow

- Root Git repository for the Expo app: `MyAndroidApp/` tracking `origin/main` (`https://github.com/Vishvam565/MyAndroidApp.git`).
- Always verify `git status` before committing and keep `.env.local`, `node_modules/`, `.expo/`, and build outputs untracked via `.gitignore`.
- Run `npx tsc --noEmit -p tsconfig.json`, `npm run lint`, and `npm test` prior to pushing.

---

## 26. Troubleshooting

| Issue | Resolution |
|---|---|
| `permission-denied` during Firestore sync | Verify `.env.local` matches `attendanceos-bd3a1`, user is signed in, and `firestore.rules` matches deployed rules (`firebase deploy --only firestore:rules`). |
| Practical/Lab class missing from Today's Schedule | Check **Timetable** division/batch vs **Profile** division/batch and ensure the slot falls within the active semester date range. |
| Firebase Auth persistence warning on native | Ensure `.env.local` is configured and Metro resolves `@firebase/auth` with React Native condition cleanly (`npx expo start -c`). |
| `npx expo install` fails with `EALLOWSCRIPTS` | Review `allowScripts` in `package.json` or update packages carefully according to Expo SDK 58 expectations. |

---

## 27. Security Considerations

- `firestore.rules` enforces `request.auth != null && request.auth.uid == userId`, immutable `ownerUid`, monotonic `revision` integers, ISO date/timestamp validation, strict `hasOnly`/`hasAll` field allowlists, and default-deny on unspecified paths.
- Firebase client keys are loaded strictly via `EXPO_PUBLIC_FIREBASE_*` environment variables (never hardcoded in source).
- Local notifications & notification preferences remain device-scoped by `ownerUid` to prevent exposing or violating Firestore schemas.

---

## 28. Project Roadmap

- **Native OS Push / Scheduled Local Reminders** *(Planned)*: Integrate `expo-notifications` when moving to EAS Development / Production builds for background OS-level pre-class alerts.
- **CSV Export Option on Reports** *(Under consideration)*: Complement existing PDF export and JSON backup with spreadsheet CSV export.
- **Archive Cleanup**: Optional removal or relocation of historical `attendance-pwa/` copy once Android parity sign-off is complete.

---

## 29. Contribution Guidelines

1. Create a feature branch from `main` (`git checkout -b feat/short-description`).
2. Keep business logic pure inside `src/utils/` and `src/services/` with matching tests in `*.test.ts` or `scripts/*.test.mjs`.
3. Follow `useAppPalette()` for Light & Dark Mode support and avoid hardcoded sample data in runtime UI.
4. Run `npx tsc --noEmit -p tsconfig.json`, `npm run lint`, and `npm test` before opening a pull request.

---

## 30. License

Licensed under the **MIT License** — see [LICENSE](file:///c:/Project/Att/MyAndroidApp/LICENSE) for full details.
