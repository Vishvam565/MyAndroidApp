import type { ParsedTimetableRecord } from '../types/domain';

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
  if (!time) return null;
  const match = TIME_24H_REGEX.exec(time.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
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
  if (divA && divB && divA !== divB) return false;

  const batchA = normalizeToken(a.batch);
  const batchB = normalizeToken(b.batch);
  if (batchA && batchB && batchA !== batchB) return false;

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
      if (!(aStart < bEnd && bStart < aEnd)) continue;

      const issueA = byRecordId[a.id];
      const issueB = byRecordId[b.id];
      if (!issueA || !issueB || issueA.duplicateWithIds.includes(b.id)) continue;

      overlapPairCount += 1;
      issueA.isOverlapping = true;
      issueB.isOverlapping = true;
      issueA.overlappingWithIds.push(b.id);
      issueB.overlappingWithIds.push(a.id);
      issueA.errors.push('Overlaps with another session on the same day.');
      issueB.errors.push('Overlaps with another session on the same day.');
    }
  }

  let errorCount = 0;
  const summaryErrors: string[] = [];
  for (const issue of Object.values(byRecordId)) {
    if (issue.errors.length > 0) {
      errorCount += 1;
    }
  }

  if (records.length === 0) {
    summaryErrors.push('Add at least one timetable slot before confirming.');
  }
  if (duplicateGroupCount > 0) {
    summaryErrors.push(`${duplicateGroupCount} duplicate slot group(s) detected.`);
  }
  if (overlapPairCount > 0) {
    summaryErrors.push(`${overlapPairCount} overlapping time conflict(s) detected.`);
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
