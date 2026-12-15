import { WEEKDAY_SHORT } from '../constants/app';
import type {
  DetectedSessionType,
  ISODateString,
  ParsedTimetableRecord,
  Subject,
  TimetableCommitMode,
  TimetableSlot,
} from '../types/domain';
import {
  doCohortScopesOverlap,
  splitCohortTokens,
} from './cohortFilters';
import { isValidIsoDateString } from './holidayEngine';

export interface RecordValidationIssue {
  recordId: string;
  errors: string[];
  warnings: string[];
  conflictDetails: string[];
  isDuplicate: boolean;
  isOverlapping: boolean;
  conflictsWithSavedSlot: boolean;
  duplicateWithIds: string[];
  overlappingWithIds: string[];
}

export interface TimetableValidationReport {
  canConfirm: boolean;
  totalRecords: number;
  errorCount: number;
  duplicateGroupCount: number;
  overlapPairCount: number;
  existingConflictCount: number;
  byRecordId: Record<string, RecordValidationIssue>;
  summaryErrors: string[];
}

export interface TimetableValidationOptions {
  existingSlots?: readonly TimetableSlot[];
  subjects?: readonly Subject[];
  commitMode?: TimetableCommitMode;
  effectiveDate?: ISODateString;
  referenceDateISO?: ISODateString;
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

function normalizeBatchSignature(value: string | null | undefined): string {
  const tokens = splitCohortTokens(value, 'batch');
  if (tokens.length === 0) return '';
  return [...new Set(tokens)].sort().join('/');
}

export function formatSessionTypeLabel(sessionType: DetectedSessionType): string {
  if (sessionType === 'practical') return 'Practical / Lab';
  if (sessionType === 'tutorial') return 'Tutorial';
  if (sessionType === 'activity') return 'Activity';
  if (sessionType === 'theory') return 'Theory';
  return 'Unknown';
}

export function describeClassSummary(params: {
  dayOfWeek: number | null;
  startTime?: string | null;
  endTime?: string | null;
  subjectCode?: string | null;
  subjectName?: string | null;
  sessionType?: string | null;
  division?: string | null;
  batch?: string | null;
}): string {
  const dayStr =
    params.dayOfWeek !== null && params.dayOfWeek >= 0 && params.dayOfWeek <= 6
      ? WEEKDAY_SHORT[params.dayOfWeek as keyof typeof WEEKDAY_SHORT]
      : 'Day?';
  const subj =
    [params.subjectCode?.trim(), params.subjectName?.trim()].filter(Boolean).join(' ') ||
    'Class';
  const timeStr =
    params.startTime && params.endTime
      ? `${params.startTime}–${params.endTime}`
      : 'Time?';
  const cohortParts: string[] = [];
  if (params.division?.trim()) cohortParts.push(`Div ${params.division.trim().toUpperCase()}`);
  if (params.batch?.trim()) cohortParts.push(`Batch ${params.batch.trim().toUpperCase()}`);
  const cohortSuffix = cohortParts.length > 0 ? `, ${cohortParts.join(', ')}` : '';
  return `${subj} (${dayStr} ${timeStr}${cohortSuffix})`;
}

function isSameNormalizedSubject(
  a: { subjectCode?: string | null; subjectName?: string | null },
  b: { subjectCode?: string | null; subjectName?: string | null },
): boolean {
  const codeA = normalizeToken(a.subjectCode);
  const codeB = normalizeToken(b.subjectCode);
  if (codeA && codeB) return codeA === codeB;
  const nameA = normalizeToken(a.subjectName);
  const nameB = normalizeToken(b.subjectName);
  return Boolean(nameA && nameB && nameA === nameB);
}

function isSlotRelevantForExistingCheck(
  slot: TimetableSlot,
  referenceDateISO?: ISODateString,
): boolean {
  if (slot.deletedAt || slot.isVerified === false) return false;
  if (!referenceDateISO) return true;
  if (slot.effectiveTo && referenceDateISO > slot.effectiveTo) return false;
  return true;
}

export function checkCandidateRecordConflicts(
  candidate: ParsedTimetableRecord,
  otherDraftRecords: readonly ParsedTimetableRecord[],
  options: {
    existingSlots?: readonly TimetableSlot[];
    subjects?: readonly Subject[];
    commitMode?: TimetableCommitMode;
    referenceDateISO?: ISODateString;
  } = {},
): {
  hasConflict: boolean;
  duplicates: string[];
  overlaps: string[];
  savedConflicts: string[];
} {
  const duplicates: string[] = [];
  const overlaps: string[] = [];
  const savedConflicts: string[] = [];

  if (candidate.dayOfWeek === null) {
    return { hasConflict: false, duplicates, overlaps, savedConflicts };
  }
  const candStart = parseTimeToMinutes(candidate.startTime);
  const candEnd = parseTimeToMinutes(candidate.endTime);
  if (candStart === null || candEnd === null || candEnd <= candStart) {
    return { hasConflict: false, duplicates, overlaps, savedConflicts };
  }

  const candSigBatch = normalizeBatchSignature(candidate.batch);
  const candDiv = normalizeToken(candidate.division);

  for (const other of otherDraftRecords) {
    if (other.id === candidate.id || other.dayOfWeek !== candidate.dayOfWeek) continue;
    const oStart = parseTimeToMinutes(other.startTime);
    const oEnd = parseTimeToMinutes(other.endTime);
    if (oStart === null || oEnd === null || oEnd <= oStart) continue;

    const exactSameTime =
      candidate.startTime?.trim() === other.startTime?.trim() &&
      candidate.endTime?.trim() === other.endTime?.trim();
    const sameSubject = isSameNormalizedSubject(candidate, other);
    const sameCohort =
      candDiv === normalizeToken(other.division) &&
      candSigBatch === normalizeBatchSignature(other.batch);

    if (exactSameTime && sameSubject && candidate.sessionType === other.sessionType && sameCohort) {
      duplicates.push(`Duplicate of ${describeClassSummary(other)}`);
      continue;
    }

    if (candStart < oEnd && oStart < candEnd && doCohortScopesOverlap(candidate, other)) {
      overlaps.push(`Overlaps with ${describeClassSummary(other)}`);
    }
  }

  const mode = options.commitMode ?? 'append';
  if (mode === 'append' && options.existingSlots && options.existingSlots.length > 0) {
    const subjectMap = new Map(
      (options.subjects ?? []).filter((s) => !s.deletedAt).map((s) => [s.id, s]),
    );
    for (const slot of options.existingSlots) {
      if (!isSlotRelevantForExistingCheck(slot, options.referenceDateISO)) continue;
      if (slot.dayOfWeek !== candidate.dayOfWeek) continue;
      const sStart = parseTimeToMinutes(slot.startTime);
      const sEnd = parseTimeToMinutes(slot.endTime);
      if (sStart === null || sEnd === null || sEnd <= sStart) continue;

      if (!doCohortScopesOverlap(candidate, slot)) continue;
      if (!(candStart < sEnd && sStart < candEnd)) continue;

      const sub = subjectMap.get(slot.subjectId);
      const desc = describeClassSummary({
        dayOfWeek: slot.dayOfWeek,
        startTime: slot.startTime,
        endTime: slot.endTime,
        subjectCode: sub?.code,
        subjectName: sub?.name,
        division: slot.division,
        batch: slot.batch,
      });

      const exactSameTime =
        candidate.startTime?.trim() === slot.startTime.trim() &&
        candidate.endTime?.trim() === slot.endTime.trim();
      const sameSub = isSameNormalizedSubject(candidate, {
        subjectCode: sub?.code,
        subjectName: sub?.name,
      });
      if (exactSameTime && sameSub) {
        savedConflicts.push(`Already exists in saved timetable: ${desc}`);
      } else {
        savedConflicts.push(`Overlaps saved timetable slot: ${desc}`);
      }
    }
  }

  return {
    hasConflict: duplicates.length > 0 || overlaps.length > 0 || savedConflicts.length > 0,
    duplicates,
    overlaps,
    savedConflicts,
  };
}

export function validateTimetableRecords(
  records: readonly ParsedTimetableRecord[],
  options: TimetableValidationOptions = {},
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
      errors.push('Select Theory, Practical / Lab, Tutorial, or Activity.');
    }

    byRecordId[rec.id] = {
      recordId: rec.id,
      errors,
      warnings,
      conflictDetails: [],
      isDuplicate: false,
      isOverlapping: false,
      conflictsWithSavedSlot: false,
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
      normalizeBatchSignature(rec.batch),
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
      const others = group.filter((other) => other.id !== rec.id);
      issue.duplicateWithIds = others.map((o) => o.id);
      const summary = describeClassSummary(rec);
      issue.errors.push('Duplicate session detected on the same day and time slot.');
      issue.conflictDetails.push(`Duplicate entry: ${summary}`);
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

      if (!doCohortScopesOverlap(a, b)) continue;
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
      issueA.conflictDetails.push(`Overlaps with ${describeClassSummary(b)}`);
      issueB.conflictDetails.push(`Overlaps with ${describeClassSummary(a)}`);
    }
  }

  let existingConflictCount = 0;
  if (
    (options.commitMode ?? 'append') === 'append' &&
    options.existingSlots &&
    options.existingSlots.length > 0
  ) {
    for (const rec of records) {
      const issue = byRecordId[rec.id];
      if (!issue) continue;
      const check = checkCandidateRecordConflicts(rec, [], {
        existingSlots: options.existingSlots,
        subjects: options.subjects,
        commitMode: 'append',
        referenceDateISO: options.referenceDateISO,
      });
      if (check.savedConflicts.length > 0) {
        existingConflictCount += 1;
        issue.conflictsWithSavedSlot = true;
        issue.warnings.push(...check.savedConflicts);
        issue.conflictDetails.push(...check.savedConflicts);
      }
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
  if (options.commitMode === 'revision') {
    const cleanDate = options.effectiveDate?.trim() ?? '';
    if (!cleanDate || !isValidIsoDateString(cleanDate)) {
      summaryErrors.push('Enter a valid effective date (YYYY-MM-DD) for the revised timetable.');
    }
  }
  if (duplicateGroupCount > 0) {
    summaryErrors.push(`${duplicateGroupCount} duplicate slot group(s) detected.`);
  }
  if (overlapPairCount > 0) {
    summaryErrors.push(`${overlapPairCount} overlapping time conflict(s) detected.`);
  }

  return {
    canConfirm:
      records.length > 0 &&
      errorCount === 0 &&
      summaryErrors.length === 0,
    totalRecords: records.length,
    errorCount,
    duplicateGroupCount,
    overlapPairCount,
    existingConflictCount,
    byRecordId,
    summaryErrors,
  };
}
