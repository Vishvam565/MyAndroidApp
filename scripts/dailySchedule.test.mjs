import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildDailyRecordStatusMap,
  buildDailySchedule,
} from "../src/utils/scheduleEngine.ts";
import {
  buildEngineSessionsFromSchedule,
  calculateOverallAttendanceReport,
} from "../src/utils/attendanceCalculationEngine.ts";
import {
  getCurrentDayOfWeek,
  getTodayISODate,
  parseISODateLocal,
} from "../src/utils/date.ts";

process.env.TZ = "Asia/Calcutta";

const mondaySemester = {
  id: "semester-4",
  name: "Semester 4",
  startDate: "2026-12-14",
  endDate: "2027-05-31",
  isActive: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

function makeSlot(id, options = {}) {
  return {
    id,
    semesterId: mondaySemester.id,
    subjectId: options.subjectId ?? `subject-${id}`,
    dayOfWeek: options.dayOfWeek ?? 1,
    startTime: options.startTime ?? "09:00",
    endTime: options.endTime ?? "10:00",
    division: options.division ?? "P",
    batch: options.batch,
    slotType: options.slotType ?? "lecture",
    isVerified: options.isVerified ?? true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

function schedule({
  date,
  today = date,
  slots,
  filters,
  semesters = [mondaySemester],
}) {
  return buildDailySchedule({
    targetDate: parseISODateLocal(date),
    todayDate: parseISODateLocal(today),
    nowMinutes: 8 * 60,
    slots,
    semesters,
    subjects: slots.map((slot) => ({
      id: slot.subjectId,
      semesterId: slot.semesterId,
      code: slot.id.toUpperCase(),
      name: `Subject ${slot.id}`,
      color: "#285900",
      createdAt: slot.createdAt,
      updatedAt: slot.updatedAt,
    })),
    filters,
  });
}

describe("daily timetable schedule", () => {
  it("shows Monday theory after the Semester 4 effective date", () => {
    const result = schedule({
      date: "2026-12-14",
      slots: [makeSlot("theory")],
    });
    assert.equal(result.dayOfWeek, 1);
    assert.equal(result.classes.length, 1);
    assert.equal(result.classes[0].slotType, "lecture");
    assert.equal(result.classes[0].subjectCode, "THEORY");
  });

  it("shows Monday practical classes", () => {
    const result = schedule({
      date: "2026-12-14",
      slots: [makeSlot("monday-lab", { slotType: "lab", batch: "P1" })],
      filters: { division: "P", batch: "P1" },
    });
    assert.equal(result.classes.length, 1);
    assert.equal(result.practicalSessions.length, 1);
  });

  it("shows Tuesday practical classes", () => {
    const result = schedule({
      date: "2026-12-15",
      slots: [
        makeSlot("tuesday-lab", { dayOfWeek: 2, slotType: "lab", batch: "P1" }),
      ],
      filters: { division: "P", batch: "P1" },
    });
    assert.equal(result.dayOfWeek, 2);
    assert.equal(result.practicalSessions.length, 1);
  });

  it("supports multiple batches in one lab time while filtering to the student's batch", () => {
    const slots = [
      makeSlot("lab-p1", { slotType: "lab", batch: "P1" }),
      makeSlot("lab-p2", { slotType: "lab", batch: "P2" }),
    ];
    assert.equal(schedule({ date: "2026-12-14", slots }).classes.length, 2);
    const p1 = schedule({
      date: "2026-12-14",
      slots,
      filters: { division: "P", batch: "P1" },
    });
    assert.deepEqual(
      p1.classes.map((item) => item.batch),
      ["P1"],
    );
  });

  it("filters a different division and keeps matching division entries", () => {
    const slots = [
      makeSlot("division-p", { division: "P" }),
      makeSlot("division-q", { division: "Q" }),
    ];
    const result = schedule({
      date: "2026-12-14",
      slots,
      filters: { division: "P" },
    });
    assert.deepEqual(
      result.classes.map((item) => item.id),
      ["division-p"],
    );
  });

  it("filters a different batch", () => {
    const slots = [
      makeSlot("batch-p1", { slotType: "lab", batch: "P1" }),
      makeSlot("batch-p2", { slotType: "lab", batch: "P2" }),
    ];
    const result = schedule({
      date: "2026-12-14",
      slots,
      filters: { batch: "P1" },
    });
    assert.deepEqual(
      result.classes.map((item) => item.id),
      ["batch-p1"],
    );
  });

  it("counts only the selected division and batch in pending attendance", () => {
    const slots = [
      makeSlot("p1-lab", { division: "P", slotType: "lab", batch: "P1" }),
      makeSlot("p2-lab", { division: "P", slotType: "lab", batch: "P2" }),
      makeSlot("q1-lab", { division: "Q", slotType: "lab", batch: "P1" }),
    ];
    const result = buildEngineSessionsFromSchedule({
      attendanceRecords: [
        {
          id: "attendance-p2",
          semesterId: mondaySemester.id,
          subjectId: "subject-p2-lab",
          slotId: "p2-lab",
          date: "2026-12-14",
          status: "PRESENT",
          markedAt: "2026-12-14T10:00:00.000Z",
          createdAt: "2026-12-14T10:00:00.000Z",
          updatedAt: "2026-12-14T10:00:00.000Z",
        },
      ],
      slots,
      subjects: slots.map((slot) => ({
        id: slot.subjectId,
        semesterId: slot.semesterId,
        code: slot.id,
        name: slot.id,
        color: "#285900",
        createdAt: slot.createdAt,
        updatedAt: slot.updatedAt,
      })),
      semesters: [mondaySemester],
      anchorDateISO: "2026-12-14",
      lookbackDays: 0,
      semesterStartDate: mondaySemester.startDate,
      filters: { division: "P", batch: "P1" },
    });
    assert.deepEqual(
      result.map((session) => session.subjectCode),
      ["p1-lab"],
    );
    assert.equal(result[0]?.status, "NOT_MARKED");
  });

  it("excludes explicitly unverified slots and retains verified ones", () => {
    const result = schedule({
      date: "2026-12-14",
      slots: [
        makeSlot("verified"),
        makeSlot("unverified", { isVerified: false }),
      ],
    });
    assert.deepEqual(
      result.classes.map((item) => item.id),
      ["verified"],
    );
  });

  it("does not show the future Monday schedule on Saturday before the semester starts", () => {
    const slots = [makeSlot("future-monday")];
    const saturday = schedule({ date: "2026-12-12", slots });
    const monday = schedule({ date: "2026-12-14", today: "2026-12-12", slots });
    assert.equal(saturday.classes.length, 0);
    assert.equal(saturday.noClassReason, "no-slots");
    assert.equal(monday.classes.length, 1);
    assert.equal(monday.classes[0].status, "upcoming");
  });

  it("uses device-local dates and Monday-through-Sunday weekday numbering", () => {
    const monday = parseISODateLocal("2026-12-14");
    const sunday = parseISODateLocal("2026-12-20");
    const utcInstantAtLocalMidnight = new Date("2026-12-13T18:30:00.000Z");
    assert.equal(getTodayISODate(monday), "2026-12-14");
    assert.equal(getTodayISODate(utcInstantAtLocalMidnight), "2026-12-14");
    assert.equal(getCurrentDayOfWeek(utcInstantAtLocalMidnight), 1);
    assert.equal(getCurrentDayOfWeek(monday), 1);
    assert.equal(getCurrentDayOfWeek(sunday), 0);
  });

  it("displays 2 theory and 2 practical classes for student batch 4P1 even when slots use P1 or P1/P2", () => {
    const mondaySlots = [
      makeSlot("t1", { startTime: "09:00", endTime: "10:00", slotType: "lecture", division: "Div P" }),
      makeSlot("t2", { startTime: "10:00", endTime: "11:00", slotType: "lecture", division: "P" }),
      makeSlot("l1", { startTime: "11:00", endTime: "13:00", slotType: "lab", division: "P", batch: "P1" }),
      makeSlot("l2", { startTime: "14:00", endTime: "16:00", slotType: "lab", division: "P", batch: "4P1/4P2" }),
      makeSlot("other-batch-l", { startTime: "11:00", endTime: "13:00", slotType: "lab", division: "P", batch: "P2" }),
      makeSlot("other-div-t", { startTime: "09:00", endTime: "10:00", slotType: "lecture", division: "Q" }),
    ];

    const result = schedule({
      date: "2026-12-14",
      slots: mondaySlots,
      filters: { division: "P", batch: "4P1" },
    });

    assert.equal(result.classes.length, 4);
    assert.equal(result.practicalSessions.length, 2);
    assert.deepEqual(
      result.classes.map((c) => c.id),
      ["t1", "t2", "l1", "l2"],
    );
  });

  it("handles theory-only and lab-only days and computes independent theory, practical, and overall percentages", () => {
    const wedTheory = [
      makeSlot("w-th-1", { dayOfWeek: 3, startTime: "09:00", endTime: "10:00", slotType: "lecture" }),
    ];
    const thuLab = [
      makeSlot("th-lab-1", { dayOfWeek: 4, startTime: "11:00", endTime: "13:00", slotType: "lab", batch: "4P1" }),
    ];

    const wedResult = schedule({ date: "2026-12-16", slots: wedTheory, filters: { division: "P", batch: "4P1" } });
    const thuResult = schedule({ date: "2026-12-17", slots: thuLab, filters: { division: "P", batch: "4P1" } });

    assert.equal(wedResult.classes.length, 1);
    assert.equal(wedResult.practicalSessions.length, 0);
    assert.equal(thuResult.classes.length, 1);
    assert.equal(thuResult.practicalSessions.length, 1);

    const sessions = buildEngineSessionsFromSchedule({
      attendanceRecords: [
        {
          id: "rec-t1",
          semesterId: mondaySemester.id,
          subjectId: "subject-t1",
          slotId: "t1",
          date: "2026-12-14",
          status: "PRESENT",
          slotType: "lecture",
          markedAt: "2026-12-14T10:00:00.000Z",
          updatedAt: "2026-12-14T10:00:00.000Z",
        },
        {
          id: "rec-t2",
          semesterId: mondaySemester.id,
          subjectId: "subject-t2",
          slotId: "t2",
          date: "2026-12-14",
          status: "ABSENT",
          slotType: "lecture",
          markedAt: "2026-12-14T11:00:00.000Z",
          updatedAt: "2026-12-14T11:00:00.000Z",
        },
        {
          id: "rec-l1",
          semesterId: mondaySemester.id,
          subjectId: "subject-l1",
          slotId: "l1",
          date: "2026-12-14",
          status: "PRESENT",
          slotType: "lab",
          markedAt: "2026-12-14T13:00:00.000Z",
          updatedAt: "2026-12-14T13:00:00.000Z",
        },
        {
          id: "rec-l2",
          semesterId: mondaySemester.id,
          subjectId: "subject-l2",
          slotId: "l2",
          date: "2026-12-14",
          status: "CANCELLED",
          slotType: "lab",
          markedAt: "2026-12-14T16:00:00.000Z",
          updatedAt: "2026-12-14T16:00:00.000Z",
        },
      ],
      slots: [...wedTheory, ...thuLab],
      subjects: [],
      semesters: [mondaySemester],
      anchorDateISO: "2026-12-14",
      lookbackDays: 0,
      filters: { division: "P", batch: "4P1" },
    });

    const report = calculateOverallAttendanceReport({ sessions });
    assert.equal(report.theory.percentage, 50);
    assert.equal(report.practical.percentage, 100);
    assert.equal(report.overall.presentCount, 2);
    assert.equal(report.overall.absentCount, 1);
    assert.equal(report.overall.cancelledCount, 1);
    assert.equal(report.overall.percentage, 66.67);
  });

  it("excludes soft-deleted records and picks highest revision in buildDailyRecordStatusMap", () => {
    const map = buildDailyRecordStatusMap(
      [
        {
          id: "2026-12-14__t1__CS101",
          semesterId: mondaySemester.id,
          subjectId: "sub-1",
          slotId: "t1",
          date: "2026-12-14",
          status: "PRESENT",
          deletedAt: "2026-12-14T11:00:00.000Z",
          revision: 5,
          markedAt: "2026-12-14T10:00:00.000Z",
          updatedAt: "2026-12-14T11:00:00.000Z",
        },
        {
          id: "2026-12-14__t2__CS102-old",
          semesterId: mondaySemester.id,
          subjectId: "sub-2",
          slotId: "t2",
          date: "2026-12-14",
          status: "PRESENT",
          revision: 2,
          markedAt: "2026-12-14T10:00:00.000Z",
          updatedAt: "2026-12-14T10:00:00.000Z",
        },
        {
          id: "2026-12-14__t2__CS102-new",
          semesterId: mondaySemester.id,
          subjectId: "sub-2",
          slotId: "t2",
          date: "2026-12-14",
          status: "ABSENT",
          revision: 3,
          markedAt: "2026-12-14T10:01:00.000Z",
          updatedAt: "2026-12-14T10:01:00.000Z",
        },
      ],
      "2026-12-14",
    );

    assert.equal(map.has("t1"), false);
    assert.equal(map.get("t2"), "ABSENT");
  });
});
