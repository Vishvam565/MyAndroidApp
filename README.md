# AttendanceOS

**AttendanceOS** is a cross-platform, offline-first student attendance tracking and timetable management application built with **Expo**, **React Native**, **TypeScript**, **Firebase Authentication**, and **Cloud Firestore**. It enables students to organize Theory, Practical/Lab, Tutorial, and Activity schedules by semester, division, and batch, mark daily attendance, manage holidays, and export semester attendance reports as PDFs.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Features](#features)
- [Technology Stack](#technology-stack)
- [Screenshots](#screenshots)
- [Installation and Setup](#installation-and-setup)
- [Build and Updates](#build-and-updates)
- [Project Structure](#project-structure)
- [Security and Privacy](#security-and-privacy)
- [Contribution and License](#contribution-and-license)

---

## Project Overview

AttendanceOS is designed to help students stay on top of their academic attendance without relying on constant internet access or manual spreadsheets:

- **Monitor Attendance Accurately**: Calculates overall, theory, and practical/lab attendance percentages separately (`Present / (Present + Absent) × 100`), excluding cancelled classes, academic holidays, and unmarked sessions from conducted totals.
- **Manage Cohort-Specific Schedules**: Filters weekly timetables and daily class lists by the student's **Semester**, **Division**, and **Batch** (including multi-batch labs).
- **Offline-First & Cloud-Synced**: Stores all records locally via `AsyncStorage` with an outbox queue so marking attendance works offline and syncs safely to Cloud Firestore when signed in and connected.

---

## Features

- **Student Onboarding & Academic Profile**: Welcome flow (`Sign In`, `Create Account`, or `Continue Offline`) and academic profile setup (name, college, department, semester, division, batch, academic year, and target attendance percentage).
- **Semester, Division & Batch Timetable**: Weekday schedule views (`Mon`–`Sun`), division/batch cohort filtering, manual **Add Slot**, slot deletion, and timetable version management.
- **Theory, Practical & Lab Sessions**: Independent tracking and percentage breakdowns for Theory (`lecture`, `tutorial`, `activity`) and Practical/Lab (`lab`) sessions.
- **Attendance Marking**: Mark each scheduled class as **Present**, **Absent**, or **Cancelled (`No Class`)**, or leave it unmarked (**Pending**).
- **Daily Schedule & Subject-Wise Breakdown**: Home Dashboard with Overall Attendance card, Today's Schedule, low-attendance warnings, and per-subject detail screens (`src/app/subject/[id].tsx`) with customizable target thresholds.
- **Attendance Percentage & Reports**: Bunk-budget (`safeBunks`) and recovery (`classesNeededToRecover`) calculations alongside subject-wise and category-wise summaries.
- **PDF Attendance Report Export**: Generates semester attendance PDFs using `expo-print` and shares/previews/saves them via `expo-sharing` and `expo-file-system`.
- **Timetable Import & Editing**: Parses pasted timetable text (`src/services/timetableParser.ts`) with editable review cards, manual class entry, and overlap/conflict validation.
- **Firebase Authentication & Cloud Sync**: Email/password sign-in, account creation, and password reset via Firebase Auth, paired with revision-tracked Firestore sync and conflict review.
- **Offline-First Persistence & Queueing**: Local `AsyncStorage` state caching (`@attendai_cache_v2:`) and an outbox queue (`@attendai_outbox_v2:`) with retry/backoff and offline-to-cloud claiming on sign-in.
- **Backup and Restore**: Export and restore complete app data as JSON backups (`src/services/storage.ts`).
- **Light and Dark Themes**: Full Light and Dark theme palettes (`src/constants/palette.ts`) toggled from the header and persisted locally.

---

## Technology Stack

| Category | Technologies |
|---|---|
| **Framework & Runtime** | Expo (`~58.1.3`), React Native (`0.88.2`), React (`19.3.0`) |
| **Navigation** | Expo Router (`~58.1.0`) |
| **Language** | TypeScript (`~6.0.3`, `strict: true`) |
| **Authentication** | Firebase Authentication (`firebase@^13.5.0`) |
| **Cloud Database** | Cloud Firestore |
| **Local Persistence** | `@react-native-async-storage/async-storage` (`2.2.0`) |
| **PDF & File Sharing** | `expo-print`, `expo-sharing`, `expo-file-system` |
| **UI & Animations** | `@expo/vector-icons`, `react-native-reanimated`, `react-native-gesture-handler`, `react-native-safe-area-context`, `expo-image` |
| **Build & OTA Updates** | EAS Build & `expo-updates` (`~58.0.23`) |
| **Testing & Linting** | Vitest (`^5.1.2`), Node test runner, `@firebase/rules-unit-testing`, ESLint (`eslint-config-expo`) |

---

## Screenshots

No application UI screenshots are currently committed in the repository (`assets/` contains app icons, splash branding, and background gradients such as `assets/branding/attendanceos-logo.png`).

---

## Installation and Setup

### Prerequisites

- **Node.js** (LTS recommended) and **npm**
- **Expo CLI** (via `npx expo`)
- **Android Studio / Android Emulator** or **Expo Go** on an Android device
- A **Firebase project** with Email/Password Authentication and Cloud Firestore enabled (optional if using offline-only mode)

### 1. Install Dependencies

```powershell
git clone https://github.com/Vishvam565/MyAndroidApp.git
cd Att
npm install
```

### 2. Configure Firebase Environment Variables

Create a `.env.local` file in the project root based on `.env.example` (`.env*.local` is gitignored so secrets are never committed):

```env
EXPO_PUBLIC_FIREBASE_API_KEY=your_api_key
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
EXPO_PUBLIC_FIREBASE_PROJECT_ID=your_project_id
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=your_project.firebasestorage.app
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
EXPO_PUBLIC_FIREBASE_APP_ID=your_app_id
EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID=your_measurement_id
```

### 3. Run Locally

```powershell
# Start Metro bundler (clear cache with -c if needed)
npx expo start -c

# Or launch directly on Android / Web
npm run android
npm run web
```

### 4. Run Checks & Tests

```powershell
npx tsc --noEmit
npm run lint
npm test
```

---

## Build and Updates

### Android APK Build vs. OTA Update

- **Android APK Build (`eas build`)**: Compiles the native Android binary and embeds JavaScript, assets, and native dependencies (`react-native-reanimated`, `expo-print`, `expo-sharing`, etc.). Required whenever native packages, Android permissions, or native `app.json` settings change.
- **OTA Update (`eas update`)**: Publishes updated JavaScript and asset bundles over the air via `expo-updates` to existing compatible APKs matching the `runtimeVersion` (`policy: "fingerprint"` in `app.json`).

### EAS Commands (from `eas.json`)

Configured build profiles in `eas.json`:

- `development` — internal development client (`channel: "development"`)
- `preview` — internal Android APK (`buildType: "apk"`, `channel: "preview"`)
- `production-apk` — extends `production` for internal Android APK (`environment: "production"`, `buildType: "apk"`)
- `production` — production store build with `autoIncrement: true` (`channel: "production"`)

```powershell
# Preview Android APK
eas build --profile preview -p android

# Production-profile Android APK
eas build --profile production-apk -p android

# Production AAB (Play Store)
eas build --profile production -p android

# Publish an OTA update to the production channel
eas update --channel production --message "Describe your update"
```

---

## Project Structure

```text
C:\Project\Att
├── assets/                     # App icons, splash branding, and hero gradients
├── scripts/                    # Node test suites & Firestore rules tests
├── src/
│   ├── app/                    # Expo Router screens and layouts
│   │   ├── (tabs)/             # Tabbed screens: Home, Timetable, Attendance, Reports, Profile
│   │   ├── subject/[id].tsx    # Subject detail & custom target threshold screen
│   │   ├── auth.tsx            # Firebase sign-in, registration & password reset
│   │   ├── onboarding.tsx      # Welcome & academic profile setup
│   │   ├── timetable-import.tsx# Timetable text parser & manual review screen
│   │   ├── pdf-report.tsx      # PDF report range selection, preview & sharing
│   │   └── notifications.tsx   # In-app notification center
│   ├── components/             # Reusable UI, FloatingTabBar, HeaderActions, and attendance cards
│   ├── config/                 # Firebase app/auth/Firestore initialization (firebase.ts)
│   ├── constants/              # App constants and Light/Dark color palettes
│   ├── context/                # AttendanceContext global state & sync orchestration
│   ├── services/               # localDb, syncEngine, firestoreSyncService, authService, PDF & parser
│   ├── types/                  # TypeScript domain models (domain.ts)
│   └── utils/                  # Attendance calculation, schedule, cohort, holiday & date engines
├── app.json                    # Expo configuration
├── eas.json                    # EAS Build profiles
├── firebase.json               # Firebase Firestore configuration
├── firestore.rules             # Firestore security rules
├── package.json                # Dependencies and npm scripts
└── tsconfig.json               # TypeScript configuration
```

---

## Security and Privacy

- **Authenticated User Ownership**: `firestore.rules` enforces `isOwner(userId)` (`request.auth != null && request.auth.uid == userId`) across every user document and subcollection (`meta/profile`, `meta/settings`, `semesters`, `subjects`, `timetableSlots`, `attendanceRecords`, `holidays`, and `exceptions`), with a default-deny fallback rule.
- **Schema & Field Validation**: Firestore rules validate `ownerUid`, `deviceId`, `revision` integers, timestamp formats, and deterministic `attendanceRecords` document keys (`date__slotId`).
- **Offline Privacy**: Users who choose **Continue Offline** keep all data strictly in local device `AsyncStorage` under `@attendai_cache_v2:local-user` without sending records to the cloud.
- **Secret Hygiene**: `.env.local` is excluded by `.gitignore` and never committed to the repository.

---

## Contribution and License

### Contributing

1. Fork the repository and create a feature branch from `main`.
2. Make your changes cleanly in TypeScript without adding hardcoded dummy data.
3. Verify your changes before opening a pull request:
   ```powershell
   npx tsc --noEmit
   npm run lint
   npm test
   ```
4. Open a pull request describing the bug fix or feature clearly.

### License

This project is licensed under the **MIT License** — see [LICENSE](./LICENSE) for details.
