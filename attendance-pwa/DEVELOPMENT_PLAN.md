# Student Attendance & AI Timetable Manager — Development Plan

> **Note on PRD Input:** No PRD document was present in `c:\Project\Att` at initialization time. This plan establishes a clean, extensible architecture tailored to the requested **Student Attendance and AI Timetable Manager** features (`onboarding`, `timetable`, `attendance`, `dashboard`, `reports`, `backup`), so any upcoming PRD rules or thresholds can be plugged directly into `src/constants/`, `src/types/`, and `src/services/` without structural rework.

---

## 1. Product Vision & Technical Goals

Build an **offline-first, mobile-first Progressive Web App (PWA)** that helps students:

1. Configure their academic profile, semester dates, and target attendance thresholds (e.g., 75% default, customizable per subject).
2. Import or generate their weekly class timetable (manual entry + future AI timetable extraction from image/PDF/text).
3. Mark daily attendance quickly (Present, Absent, Cancelled/No Class, Duty/Medical Leave) with instant safe-bunk / recovery calculations.
4. Track overall and per-subject attendance health on an intuitive mobile-first dashboard.
5. Export detailed reports and perform full offline JSON backup & restore.
6. Package smoothly into native Android/iOS later via **Capacitor**.

---

## 2. Architecture & Folder Boundaries

```text
src/
  components/    # Reusable, domain-agnostic UI primitives (Button, Card, BottomNav, Badge)
  pages/         # Route-level page components wired to React Router
  layouts/       # Responsive mobile-first shells (AppShell with header & bottom navigation)
  features/      # Domain modules (UI + feature-local hooks/components):
    onboarding/  # First-run setup, profile & semester wizard
    timetable/   # Weekly schedule grid, slot editor, AI timetable import workflow
    attendance/  # Daily class check-in, quick mark actions, history edits
    dashboard/   # Today's classes, attendance health summary, risk alerts
    reports/     # Subject-wise breakdown, date-range logs, CSV/PDF export
    backup/      # Full IndexedDB JSON export/import & data reset
  database/      # Dexie.js database instance, schema versioning, typed tables, seed/health helpers
  services/      # Pure business logic & repository services (isolated from React UI)
  hooks/         # Reusable React hooks bridging services/Dexie live queries to UI
  utils/         # Pure helper functions (date math, percentage & bunk calculators)
  types/         # Shared strict TypeScript domain interfaces & union types
  constants/     # App routes, default thresholds, weekdays, storage/DB constants
  assets/        # Static bundled images/SVGs
public/          # PWA icons, static manifest assets
```

### Key Architectural Rules

- **Strict Separation of Concerns:** React components never compute raw attendance math or write raw IndexedDB queries directly—business rules live in `src/services/` and `src/utils/`.
- **Offline-First Source of Truth:** All user data persists locally in **IndexedDB** via **Dexie.js** (`AttendanceManagerDB`). Network connectivity is never required for core tracking.
- **Capacitor Readiness:** Avoid browser-only assumptions (no hard reliance on `window.location` host routing issues; clean service abstractions for future Capacitor Filesystem / LocalNotifications / Camera plugins).

---

## 3. Local Database Schema (Dexie.js / IndexedDB)

Database Name: `AttendanceManagerDB` (Schema `v1`)

| Table            | Primary Key | Indexed Fields                                                  | Purpose                                                                      |
| :--------------- | :---------- | :-------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| `profiles`       | `id`        | `updatedAt`                                                     | Student name, institution, default target %, onboarding status               |
| `semesters`      | `id`        | `isActive, startDate, endDate`                                  | Academic terms and active semester selection                                 |
| `subjects`       | `id`        | `semesterId, code, name`                                        | Course metadata, credits, color tag, per-subject target %                    |
| `timetableSlots` | `id`        | `semesterId, subjectId, dayOfWeek, startTime`                   | Weekly recurring schedule slots & room/instructor info                       |
| `attendanceLogs` | `id`        | `semesterId, subjectId, slotId, date, status, [subjectId+date]` | Daily class attendance records (`present`, `absent`, `cancelled`, `excused`) |
| `holidays`       | `id`        | `semesterId, date`                                              | Non-instructional days / institutional holidays                              |
| `aiImportJobs`   | `id`        | `status, createdAt`                                             | Audit trail & parsed draft payloads from AI timetable extraction             |

---

## 4. Phased Implementation Plan

### Phase 1 — Project Foundation _(Current Milestone)_

- Initialize Vite + React + TypeScript (`strict: true`) project.
- Configure Tailwind CSS v4 (`@tailwindcss/vite`) with mobile-first viewport and safe-area utilities.
- Configure `vite-plugin-pwa` with Web App Manifest, Workbox offline precaching, and app icons.
- Configure ESLint (flat config) + Prettier + `npm run check` / `lint` / `format` scripts.
- Establish clean `src/` directory layout, React Router route map, mobile-first `AppShell` layout, and Dexie.js database schema + service foundation.
- Verify `tsc -b`, ESLint, production build, and live dev server.

### Phase 2 — Onboarding & Academic Setup (`features/onboarding`)

- Welcome flow & onboarding gate when no active profile/semester exists.
- Student profile form, active semester date range, and default target percentage (e.g. 75%).
- Subject catalog CRUD (color picker, code, credits, custom threshold override).

### Phase 3 — Timetable & AI Timetable Manager (`features/timetable`)

- Interactive mobile-first weekly timetable view (Mon–Sun tabs + time-sorted cards).
- Manual slot creation/editing with overlap conflict validation in `services/`.
- AI Timetable Parser interface: upload timetable image/PDF or paste text -> structured JSON draft review -> one-tap commit to `subjects` and `timetableSlots` (pluggable AI provider adapter in `services/`).

### Phase 4 — Attendance Tracking Engine (`features/attendance`)

- "Today's Classes" queue derived from `timetableSlots` minus `holidays`.
- One-tap marking (`Present`, `Absent`, `Cancelled`, `Excused`) + extra/makeup class logging.
- Pure calculation utilities: current %, safe-to-bunk count, classes-needed-to-recover count.

### Phase 5 — Dashboard & Insights (`features/dashboard`)

- Overall attendance ring/summary card, at-risk subject warnings, today's schedule timeline, and quick-mark triggers.

### Phase 6 — Reports & Analytics (`features/reports`)

- Subject-wise attendance breakdown, monthly calendar heatmap/log, and CSV export.

### Phase 7 — Backup, Restore & Capacitor Migration (`features/backup`)

- Full database JSON export with schema version metadata + validation-checked restore/merge.
- Capacitor initialization (`@capacitor/core`, Android/iOS platforms) and native storage/notification adapters.
