import type { ParsedTimetableRecord } from '@/types';

export interface RecordValidationIssue {
  recordId: string;
  errors: string[];
  warnings: string[];
  isDuplicate: boolean;
  isOverlapping: boolean;
  duplicateWithIds: string[];
  overlappingWithIds: string[];
}

export interface TimetableValidationReport {
  canConfirm: boolean;
  totalRecords: number;
  errorCount: number;
  duplicateGroupCount: number;
  overlapPairCount: number;
  byRecordId: Record<string, RecordValidationIssue>;
  summaryErrors: string[];
}

const TIME_24H_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseTimeToMinutes(time: string | null | undefined): number | null {
  if (!time) {
    return null;
  }
  const match = TIME_24H_REGEX.exec(time.trim());
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours * 60 + minutes;
}

export function validateTimeRange(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
): { isValid: boolean; error?: string; warning?: string } {
  if (!startTime || !endTime) {
    return { isValid: false, error: 'Both start time and end time are required.' };
  }

  const startMinutes = parseTimeToMinutes(startTime);
  const endMinutes = parseTimeToMinutes(endTime);

  if (startMinutes === null || endMinutes === null) {
    return { isValid: false, error: 'Use valid 24-hour HH:mm times.' };
  }

  if (endMinutes <= startMinutes) {
    return { isValid: false, error: 'End time must be later than start time.' };
  }

  const duration = endMinutes - startMinutes;
  if (duration < 20) {
    return {
      isValid: true,
      warning: `Very short session (${duration} min). Verify start and end times.`,
    };
  }

  return { isValid: true };
}

function normalizeToken(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
}

function cohortsConflict(a: ParsedTimetableRecord, b: ParsedTimetableRecord): boolean {
  const divA = normalizeToken(a.division);
  const divB = normalizeToken(b.division);
  if (divA && divB && divA !== divB) {
    return false;
  }

  const batchA = normalizeToken(a.batch);
  const batchB = normalizeToken(b.batch);
  if (batchA && batchB && batchA !== batchB) {
    return false;
  }

  return true;
}

export function validateTimetableRecords(
  records: readonly ParsedTimetableRecord[],
): TimetableValidationReport {
  const byRecordId: Record<string, RecordValidationIssue> = {};

  for (const rec of records) {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (rec.dayOfWeek === null) {
      errors.push('Select a day of the week.');
    }

    const timeCheck = validateTimeRange(rec.startTime, rec.endTime);
    if (!timeCheck.isValid && timeCheck.error) {
      errors.push(timeCheck.error);
    }
    if (timeCheck.warning) {
      warnings.push(timeCheck.warning);
    }

    if (!rec.subjectName?.trim() && !rec.subjectCode?.trim()) {
      errors.push('Enter a subject name or subject code.');
    } else if (!rec.subjectName?.trim()) {
      errors.push('Enter the full subject name.');
    }

    if (rec.sessionType === 'unknown') {
      errors.push('Select Theory, Practical, or Tutorial.');
    }

    byRecordId[rec.id] = {
      recordId: rec.id,
      errors,
      warnings,
      isDuplicate: false,
      isOverlapping: false,
      duplicateWithIds: [],
      overlappingWithIds: [],
    };
  }

  // 1. Detect duplicate sessions
  const signatureBuckets = new Map<string, ParsedTimetableRecord[]>();
  for (const rec of records) {
    if (rec.dayOfWeek === null || !rec.startTime || !rec.endTime) continue;
    const subjectKey = normalizeToken(rec.subjectCode) || normalizeToken(rec.subjectName);
    if (!subjectKey) continue;

    const sig = [
      rec.dayOfWeek,
      rec.startTime.trim(),
      rec.endTime.trim(),
      subjectKey,
      rec.sessionType,
      normalizeToken(rec.division),
      normalizeToken(rec.batch),
    ].join('|');

    const bucket = signatureBuckets.get(sig) ?? [];
    bucket.push(rec);
    signatureBuckets.set(sig, bucket);
  }

  let duplicateGroupCount = 0;
  for (const group of signatureBuckets.values()) {
    if (group.length < 2) continue;
    duplicateGroupCount += 1;
    for (const rec of group) {
      const issue = byRecordId[rec.id];
      if (!issue) continue;
      issue.isDuplicate = true;
      issue.duplicateWithIds = group.filter((other) => other.id !== rec.id).map((o) => o.id);
      issue.errors.push('Duplicate session detected on the same day and time slot.');
    }
  }

  // 2. Detect overlapping sessions (same day, overlapping minutes, conflicting cohort)
  let overlapPairCount = 0;
  for (let i = 0; i < records.length; i += 1) {
    const a = records[i];
    if (!a || a.dayOfWeek === null) continue;
    const aStart = parseTimeToMinutes(a.startTime);
    const aEnd = parseTimeToMinutes(a.endTime);
    if (aStart === null || aEnd === null || aEnd <= aStart) continue;

    for (let j = i + 1; j < records.length; j += 1) {
      const b = records[j];
      if (!b || b.dayOfWeek !== a.dayOfWeek) continue;
      const bStart = parseTimeToMinutes(b.startTime);
      const bEnd = parseTimeToMinutes(b.endTime);
      if (bStart === null || bEnd === null || bEnd <= bStart) continue;

      if (!cohortsConflict(a, b)) continue;

      const overlaps = aStart < bEnd && bStart < aEnd;
      if (!overlaps) continue;

      const issueA = byRecordId[a.id];
      const issueB = byRecordId[b.id];
      if (!issueA || !issueB) continue;

      // Skip overlap error if they are already marked as exact duplicates of each other
      if (issueA.duplicateWithIds.includes(b.id)) {
        continue;
      }

      overlapPairCount += 1;
      issueA.isOverlapping = true;
      issueB.isOverlapping = true;
      issueA.overlappingWithIds.push(b.id);
      issueB.overlappingWithIds.push(a.id);

      const labelB = b.subjectCode || b.subjectName || 'another session';
      const labelA = a.subjectCode || a.subjectName || 'another session';
      issueA.errors.push(`Overlaps with ${labelB} (${b.startTime}–${b.endTime}).`);
      issueB.errors.push(`Overlaps with ${labelA} (${a.startTime}–${a.endTime}).`);
    }
  }

  const summaryErrors: string[] = [];
  if (records.length === 0) {
    summaryErrors.push('Add at least one verified timetable session before confirming.');
  }

  let errorCount = 0;
  for (const issue of Object.values(byRecordId)) {
    if (issue.errors.length > 0) {
      errorCount += 1;
    }
  }

  if (duplicateGroupCount > 0) {
    summaryErrors.push(`${duplicateGroupCount} duplicate session group(s) must be resolved.`);
  }
  if (overlapPairCount > 0) {
    summaryErrors.push(`${overlapPairCount} overlapping time slot conflict(s) detected.`);
  }
  if (errorCount > 0 && duplicateGroupCount === 0 && overlapPairCount === 0) {
    summaryErrors.push(`${errorCount} record(s) have missing or invalid fields.`);
  }

  return {
    canConfirm: records.length > 0 && errorCount === 0,
    totalRecords: records.length,
    errorCount,
    duplicateGroupCount,
    overlapPairCount,
    byRecordId,
    summaryErrors,
  };
}

export function filterTimetableRecords(
  records: readonly ParsedTimetableRecord[],
  filters: { division?: string; batch?: string },
): ParsedTimetableRecord[] {
  const targetDiv = normalizeToken(filters.division);
  const targetBatch = normalizeToken(filters.batch);

  return records.filter((rec) => {
    if (targetDiv && targetDiv !== 'ALL') {
      const recDiv = normalizeToken(rec.division);
      if (recDiv !== targetDiv) {
        return false;
      }
    }
    if (targetBatch && targetBatch !== 'ALL') {
      const recBatch = normalizeToken(rec.batch);
      if (recBatch !== targetBatch) {
        return false;
      }
    }
    return true;
  });
}

export function extractDistinctFilterValues(records: readonly ParsedTimetableRecord[]): {
  divisions: string[];
  batches: string[];
} {
  const divisions = new Set<string>();
  const batches = new Set<string>();

  for (const rec of records) {
    const d = rec.division?.trim();
    if (d) divisions.add(d.toUpperCase());
    const b = rec.batch?.trim();
    if (b) batches.add(b.toUpperCase());
  }

  return {
    divisions: Array.from(divisions).sort(),
    batches: Array.from(batches).sort(),
  };
}
