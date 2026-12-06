import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/database';
import type { ParsedTimetableRecord, TimetableExtractionResult } from '@/types';
import {
  extractDistinctFilterValues,
  filterTimetableRecords,
  validateTimeRange,
  validateTimetableRecords,
} from '@/utils';

import { saveExtractionDraft } from './extraction/timetableDraftService';
import {
  confirmVerifiedTimetable,
  getActiveTimetable,
  TimetableVerificationError,
} from './timetableService';

function makeRecord(overrides: Partial<ParsedTimetableRecord> = {}): ParsedTimetableRecord {
  return {
    id: `rec-${Math.random().toString(36).slice(2, 8)}`,
    pageNumber: 1,
    dayOfWeek: 1,
    dayLabel: 'Monday',
    startTime: '09:00',
    endTime: '10:00',
    subjectCode: 'CS301',
    subjectName: 'Operating Systems',
    sessionType: 'theory',
    division: 'A',
    batch: null,
    room: 'LH-204',
    faculty: 'Dr. Kavita Rao',
    rawText: 'CS301 Operating Systems',
    confidence: 95,
    warnings: [],
    needsReview: false,
    ...overrides,
  };
}

describe('Timetable Verification module (validation, conflicts, filters & Dexie confirmation)', () => {
  beforeEach(async () => {
    await db.open();
    await db.semesters.clear();
    await db.subjects.clear();
    await db.timetableSlots.clear();
    await db.aiImportJobs.clear();
  });

  it('validates start and end times strictly', () => {
    expect(validateTimeRange(null, '10:00').isValid).toBe(false);
    expect(validateTimeRange('10:00', '10:00').isValid).toBe(false);
    expect(validateTimeRange('11:00', '10:00').isValid).toBe(false);
    expect(validateTimeRange('25:00', '26:00').isValid).toBe(false);

    const shortCheck = validateTimeRange('09:00', '09:10');
    expect(shortCheck.isValid).toBe(true);
    expect(shortCheck.warning).toBeDefined();

    expect(validateTimeRange('09:00', '10:00').isValid).toBe(true);
  });

  it('detects duplicate sessions and blocks confirmation', () => {
    const r1 = makeRecord({ id: 'r1' });
    const r2 = makeRecord({ id: 'r2' });

    const report = validateTimetableRecords([r1, r2]);
    expect(report.canConfirm).toBe(false);
    expect(report.duplicateGroupCount).toBe(1);
    expect(report.byRecordId.r1?.isDuplicate).toBe(true);
    expect(report.byRecordId.r2?.isDuplicate).toBe(true);
  });

  it('detects overlapping sessions on the same day for the same cohort while allowing parallel batches', () => {
    const lectureA = makeRecord({
      id: 'a',
      dayOfWeek: 2,
      startTime: '09:00',
      endTime: '10:30',
      subjectCode: 'CS301',
      subjectName: 'Operating Systems',
      division: 'A',
      batch: null,
    });
    const lectureB = makeRecord({
      id: 'b',
      dayOfWeek: 2,
      startTime: '10:00',
      endTime: '11:00',
      subjectCode: 'CS302',
      subjectName: 'DBMS',
      division: 'A',
      batch: null,
    });

    const conflictReport = validateTimetableRecords([lectureA, lectureB]);
    expect(conflictReport.canConfirm).toBe(false);
    expect(conflictReport.overlapPairCount).toBe(1);
    expect(conflictReport.byRecordId.a?.isOverlapping).toBe(true);
    expect(conflictReport.byRecordId.b?.isOverlapping).toBe(true);

    // Parallel labs in different batches (B1 vs B2) at the same time must NOT conflict
    const labB1 = makeRecord({
      id: 'lab1',
      dayOfWeek: 3,
      startTime: '14:00',
      endTime: '16:00',
      subjectCode: 'CS301',
      subjectName: 'OS Lab',
      sessionType: 'practical',
      division: 'A',
      batch: 'B1',
    });
    const labB2 = makeRecord({
      id: 'lab2',
      dayOfWeek: 3,
      startTime: '14:00',
      endTime: '16:00',
      subjectCode: 'CS302',
      subjectName: 'DBMS Lab',
      sessionType: 'practical',
      division: 'A',
      batch: 'B2',
    });

    const parallelReport = validateTimetableRecords([labB1, labB2]);
    expect(parallelReport.canConfirm).toBe(true);
    expect(parallelReport.overlapPairCount).toBe(0);
  });

  it('filters extracted records cleanly by division and batch', () => {
    const records = [
      makeRecord({ id: '1', division: 'A', batch: 'B1' }),
      makeRecord({ id: '2', division: 'A', batch: 'B2' }),
      makeRecord({ id: '3', division: 'B', batch: 'B1' }),
    ];

    const distinct = extractDistinctFilterValues(records);
    expect(distinct.divisions).toEqual(['A', 'B']);
    expect(distinct.batches).toEqual(['B1', 'B2']);

    expect(filterTimetableRecords(records, { division: 'A' })).toHaveLength(2);
    expect(filterTimetableRecords(records, { batch: 'B2' })).toHaveLength(1);
    expect(filterTimetableRecords(records, { division: 'B', batch: 'B1' })).toHaveLength(1);
  });

  it('blocks confirming invalid records and saves only verified records to Dexie on confirmation', async () => {
    const invalidDraftRecord = makeRecord({
      id: 'bad-1',
      startTime: '11:00',
      endTime: '10:00',
    });

    await expect(
      confirmVerifiedTimetable({
        records: [invalidDraftRecord],
      }),
    ).rejects.toThrow(TimetableVerificationError);

    expect(await db.timetableSlots.count()).toBe(0);

    // Save an unverified extraction draft first
    const draftPayload: TimetableExtractionResult = {
      providerId: 'local-pdf-ocr',
      fileName: 'verify-test.pdf',
      fileSizeBytes: 1024,
      sourceKind: 'pdf',
      pageCount: 1,
      pages: [],
      records: [invalidDraftRecord],
      overallConfidence: 70,
      warnings: [],
      rawTextSummary: 'CS301 Operating Systems',
      extractedAt: new Date().toISOString(),
    };
    const job = await saveExtractionDraft(draftPayload);

    // Confirm valid verified records (including room & faculty)
    const verifiedRecords = [
      makeRecord({
        id: 'v1',
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '10:00',
        subjectCode: 'CS301',
        subjectName: 'Operating Systems',
        sessionType: 'theory',
        division: 'A',
        batch: null,
        room: 'LH-204',
        faculty: 'Dr. Kavita Rao',
      }),
      makeRecord({
        id: 'v2',
        dayOfWeek: 1,
        startTime: '14:00',
        endTime: '16:00',
        subjectCode: 'CS302',
        subjectName: 'DBMS Lab',
        sessionType: 'practical',
        division: 'A',
        batch: 'B1',
        room: 'DB Lab 1',
        faculty: 'Prof. Rohan Nair',
      }),
    ];

    const confirmed = await confirmVerifiedTimetable({
      draftId: job.id,
      records: verifiedRecords,
    });

    expect(confirmed.subjects).toHaveLength(2);
    expect(confirmed.slots).toHaveLength(2);
    expect(confirmed.slots.every((slot) => slot.isVerified === true)).toBe(true);

    // Ensure an unverified slot directly in DB is never surfaced by getActiveTimetable()
    await db.timetableSlots.put({
      id: 'unverified-rogue-slot',
      semesterId: confirmed.semester!.id,
      subjectId: confirmed.subjects[0]!.id,
      dayOfWeek: 5,
      startTime: '16:00',
      endTime: '17:00',
      isVerified: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const active = await getActiveTimetable();
    expect(active.slots).toHaveLength(2);
    expect(active.slots.some((s) => s.id === 'unverified-rogue-slot')).toBe(false);

    const updatedJob = await db.aiImportJobs.get(job.id);
    expect(updatedJob?.status).toBe('applied');
  });
});
