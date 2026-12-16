import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  clearAllNotifications,
  countUnreadNotifications,
  DEFAULT_NOTIFICATION_PREFERENCES,
  deleteNotificationById,
  evaluateGenuineNotifications,
  filterNotificationsByCategory,
  markAllNotificationsRead,
  markNotificationRead,
  resolveSafeNotificationRoute,
  upsertNotification,
} from "../src/services/notificationEngine.ts";
import { calculateOverallAttendanceReport } from "../src/utils/attendanceCalculationEngine.ts";
import { parseISODateLocal } from "../src/utils/date.ts";
import { buildDailySchedule } from "../src/utils/scheduleEngine.ts";

describe("notification center engine and attendance PDF removal regressions", () => {
  it("tracks unread count, marks single/all as read, deletes, and clears", () => {
    let items = [];
    const prefs = { ...DEFAULT_NOTIFICATION_PREFERENCES };

    items = upsertNotification(
      items,
      {
        id: "n-1",
        userId: "user-1",
        title: "Class Upcoming",
        message: "DBMS in 10 mins",
        category: "reminders",
        timestamp: "2026-12-14T08:50:00.000Z",
        actionRoute: "/(tabs)/attendance",
      },
      prefs,
    ).next;

    items = upsertNotification(
      items,
      {
        id: "n-2",
        userId: "user-1",
        title: "Lab Reminder",
        message: "OOPJ Lab in 15 mins",
        category: "practical",
        timestamp: "2026-12-14T10:45:00.000Z",
        actionRoute: "/(tabs)/attendance",
      },
      prefs,
    ).next;

    assert.equal(items.length, 2);
    assert.equal(countUnreadNotifications(items), 2);
    assert.equal(filterNotificationsByCategory(items, "practical").length, 1);

    // Duplicate prevention
    const dupRes = upsertNotification(
      items,
      {
        id: "n-1",
        userId: "user-1",
        title: "Class Upcoming",
        message: "DBMS in 10 mins",
        category: "reminders",
      },
      prefs,
    );
    assert.equal(dupRes.changed, false);
    assert.equal(dupRes.next.length, 2);

    // Mark single read
    items = markNotificationRead(items, "n-1").next;
    assert.equal(countUnreadNotifications(items), 1);

    // Mark all read
    items = markAllNotificationsRead(items).next;
    assert.equal(countUnreadNotifications(items), 0);

    // Delete single
    items = deleteNotificationById(items, "n-1").next;
    assert.equal(items.length, 1);

    // Clear all
    items = clearAllNotifications();
    assert.equal(items.length, 0);
  });

  it("respects user notification preferences for each category", () => {
    const prefs = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      practicalReminders: false,
      syncNotifications: false,
    };

    const blockedLab = upsertNotification(
      [],
      {
        id: "lab-1",
        userId: "u1",
        title: "Lab Upcoming",
        message: "Java Lab",
        category: "practical",
      },
      prefs,
    );
    assert.equal(blockedLab.changed, false);
    assert.equal(blockedLab.next.length, 0);

    const blockedSync = upsertNotification(
      [],
      {
        id: "sync-1",
        userId: "u1",
        title: "Synced",
        message: "Done",
        category: "sync",
      },
      prefs,
    );
    assert.equal(blockedSync.changed, false);

    const allowedSec = upsertNotification(
      [],
      {
        id: "sec-1",
        userId: "u1",
        title: "Signed In",
        message: "New login",
        category: "security",
      },
      prefs,
    );
    assert.equal(allowedSec.changed, true);
    assert.equal(allowedSec.next.length, 1);
  });

  it("generates genuine duplicate-free notifications for 2 theory + 2 lab schedule & target warnings", () => {
    const sem = {
      id: "sem-4",
      name: "Semester 4",
      startDate: "2026-12-01",
      endDate: "2027-05-01",
      isActive: true,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    const subjects = [
      { id: "sub-th1", semesterId: "sem-4", code: "TH1", name: "DBMS", color: "#285900", targetPercentage: 75, createdAt: "", updatedAt: "" },
      { id: "sub-lb1", semesterId: "sem-4", code: "LB1", name: "OOPJ Lab", color: "#4F8700", targetPercentage: 75, createdAt: "", updatedAt: "" },
    ];
    const slots = [
      { id: "s1", semesterId: "sem-4", subjectId: "sub-th1", dayOfWeek: 1, startTime: "09:00", endTime: "10:00", slotType: "lecture", division: "P", isVerified: true, createdAt: "", updatedAt: "" },
      { id: "s2", semesterId: "sem-4", subjectId: "sub-lb1", dayOfWeek: 1, startTime: "10:10", endTime: "12:00", slotType: "lab", division: "P", batch: "4P1", isVerified: true, createdAt: "", updatedAt: "" },
    ];

    const todaySchedule = buildDailySchedule({
      targetDate: parseISODateLocal("2026-12-14"),
      todayDate: parseISODateLocal("2026-12-14"),
      nowMinutes: 10 * 60 + 2, // s1 completed (unmarked), s2 upcoming in 8 min
      slots,
      semesters: [sem],
      subjects,
      filters: { division: "P", batch: "4P1" },
    });

    const overallReport = calculateOverallAttendanceReport({
      sessions: [
        { subjectId: "sub-th1", subjectCode: "TH1", subjectName: "DBMS", date: "2026-12-10", status: "ABSENT", slotType: "lecture", targetPercentage: 75 },
      ],
      subjects,
    });

    const first = evaluateGenuineNotifications({
      existing: [],
      userId: "u1",
      todayISO: "2026-12-14",
      todaySchedule,
      overallReport,
      attendanceRecords: [],
      prefs: DEFAULT_NOTIFICATION_PREFERENCES,
    });

    assert.equal(first.changed, true);
    assert.ok(first.next.some((n) => n.id === "tt-today-2026-12-14"));
    assert.ok(first.next.some((n) => n.id === "unmarked-2026-12-14-s1"));
    assert.ok(first.next.some((n) => n.id === "upcoming-2026-12-14-s2" && n.category === "practical"));
    assert.ok(first.next.some((n) => n.id === "low-att-sub-th1"));

    // Second pass with identical state should not duplicate anything
    const second = evaluateGenuineNotifications({
      existing: first.next,
      userId: "u1",
      todayISO: "2026-12-14",
      todaySchedule,
      overallReport,
      attendanceRecords: [],
      prefs: DEFAULT_NOTIFICATION_PREFERENCES,
    });
    assert.equal(second.changed, false);
    assert.equal(second.next.length, first.next.length);
  });

  it("resolves only safe known routes", () => {
    assert.equal(resolveSafeNotificationRoute("/(tabs)/attendance"), "/(tabs)/attendance");
    assert.equal(resolveSafeNotificationRoute("/subject/sub-123"), "/subject/sub-123");
    assert.equal(resolveSafeNotificationRoute("/unknown-route"), "/(tabs)");
    assert.equal(resolveSafeNotificationRoute(undefined), "/(tabs)");
  });

  it("isolates all PDF controls inside the HeaderActions PDF icon route and removes PDF UI from tabs", () => {
    const attendanceSource = fs.readFileSync(
      path.resolve("src/app/(tabs)/attendance.tsx"),
      "utf8",
    );
    const reportsExists = fs.existsSync(
      path.resolve("src/app/(tabs)/reports.tsx"),
    );
    const headerActionsSource = fs.readFileSync(
      path.resolve("src/components/HeaderActions.tsx"),
      "utf8",
    );
    const pdfRouteSource = fs.readFileSync(
      path.resolve("src/app/pdf-report.tsx"),
      "utf8",
    );

    assert.equal(reportsExists, false);
    assert.equal(attendanceSource.includes("useAttendancePdfExport"), false);
    assert.equal(attendanceSource.includes("AttendancePdfPreviewModal"), false);
    assert.equal(attendanceSource.includes("Share PDF"), false);
    assert.equal(attendanceSource.includes("Preview PDF"), false);

    assert.equal(headerActionsSource.includes("/pdf-report"), true);
    assert.equal(pdfRouteSource.includes("useAttendancePdfExport"), true);
    assert.equal(pdfRouteSource.includes("AttendancePdfPreviewModal"), true);
    assert.equal(pdfRouteSource.includes("Report Period"), true);
    assert.equal(pdfRouteSource.includes("Preview PDF"), true);
    assert.equal(pdfRouteSource.includes("Share PDF"), true);
    assert.equal(pdfRouteSource.includes("PDF Report Summary"), false);
    assert.equal(pdfRouteSource.includes("Subject-wise Summary"), false);

    const subjectsSource = fs.readFileSync(
      path.resolve("src/app/(tabs)/subjects.tsx"),
      "utf8",
    );
    assert.equal(attendanceSource.includes("Subject Breakdown"), false);
    assert.equal(attendanceSource.includes("SubjectBreakdownCard"), false);
    assert.equal(subjectsSource.includes("Subject Breakdown"), true);
    assert.equal(subjectsSource.includes("SubjectBreakdownCard"), true);

    const tabsLayoutSource = fs.readFileSync(
      path.resolve("src/app/(tabs)/_layout.tsx"),
      "utf8",
    );
    const floatingTabBarSource = fs.readFileSync(
      path.resolve("src/components/FloatingTabBar.tsx"),
      "utf8",
    );
    assert.equal(tabsLayoutSource.includes('name="reports"'), false);
    assert.equal(tabsLayoutSource.includes('name="subjects"'), true);
    assert.equal(floatingTabBarSource.includes("reports:"), false);
    assert.equal(floatingTabBarSource.includes("subjects:"), true);
    assert.equal(resolveSafeNotificationRoute("/(tabs)/reports"), "/(tabs)");
  });
});
