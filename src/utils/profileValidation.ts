import { DEFAULT_ATTENDANCE_TARGET } from '@/constants/app';
import type { StudentProfileInput } from '@/types/domain';

export type ProfileFieldName =
  | 'studentName'
  | 'collegeName'
  | 'department'
  | 'semester'
  | 'division'
  | 'batch'
  | 'academicYear';

export type ProfileFieldErrors = Partial<Record<ProfileFieldName, string>>;

export interface NormalizedStudentProfileInput {
  studentName?: string;
  collegeName: string;
  department: string;
  semester: string;
  division: string;
  batch: string;
  academicYear: string;
  defaultTargetPercentage: number;
}

export interface ProfileValidationResult {
  isValid: boolean;
  errors: ProfileFieldErrors;
  normalized: NormalizedStudentProfileInput;
}

export const ACADEMIC_YEAR_SPAN_YEARS = 4;

const ACADEMIC_YEAR_PATTERN = /^(\d{4})-(\d{2}|\d{4})$/;
const FOUR_DIGIT_YEAR_PATTERN = /^\d{4}$/;

export function formatAcademicYearFourYearRange(
  startYearInput: string,
  spanYears = ACADEMIC_YEAR_SPAN_YEARS,
): string | null {
  const clean = startYearInput.trim();
  if (!FOUR_DIGIT_YEAR_PATTERN.test(clean)) {
    return null;
  }
  const startYear = Number(clean);
  if (!Number.isInteger(startYear) || startYear < 1990 || startYear > 2100) {
    return null;
  }
  return `${startYear}-${startYear + spanYears}`;
}

export function extractAcademicStartYear(value?: string): string {
  const clean = (value ?? '').trim();
  const match = /^(\d{4})(?:-\d{2,4})?$/.exec(clean);
  if (match?.[1]) {
    return match[1];
  }
  return String(new Date().getFullYear());
}

export function normalizeStudentProfileInput(
  input: StudentProfileInput,
): NormalizedStudentProfileInput {
  const trimmedName = input.studentName?.trim();
  const rawYear = input.academicYear.trim();
  const expandedYear = formatAcademicYearFourYearRange(rawYear) ?? rawYear;

  return {
    studentName: trimmedName ? trimmedName : undefined,
    collegeName: input.collegeName.trim(),
    department: input.department.trim(),
    semester: input.semester.trim(),
    division: input.division.trim(),
    batch: input.batch.trim(),
    academicYear: expandedYear,
    defaultTargetPercentage: Math.min(
      95,
      Math.max(50, input.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET),
    ),
  };
}

export function validateStudentProfileInput(input: StudentProfileInput): ProfileValidationResult {
  const normalized = normalizeStudentProfileInput(input);
  const errors: ProfileFieldErrors = {};

  if (normalized.studentName && normalized.studentName.length > 80) {
    errors.studentName = 'Student name must be 80 characters or fewer.';
  }

  if (normalized.collegeName.length < 2) {
    errors.collegeName = 'Enter your college or university name (at least 2 characters).';
  } else if (normalized.collegeName.length > 120) {
    errors.collegeName = 'College name must be 120 characters or fewer.';
  }

  if (normalized.department.length < 2) {
    errors.department = 'Enter your branch or department (e.g., Computer Engineering).';
  } else if (normalized.department.length > 80) {
    errors.department = 'Branch / department must be 80 characters or fewer.';
  }

  if (!normalized.semester) {
    errors.semester = 'Select or enter your current semester.';
  }

  if (!normalized.division) {
    errors.division = 'Enter your division (e.g., A, B, CS-1).';
  }

  if (!normalized.batch) {
    errors.batch = 'Enter your batch (e.g., B1, Batch 2).';
  }

  if (!normalized.academicYear) {
    errors.academicYear = 'Enter the academic start year (e.g., 2025 for 2025-2029).';
  } else {
    const match = ACADEMIC_YEAR_PATTERN.exec(normalized.academicYear);
    if (!match) {
      errors.academicYear = 'Use format YYYY-YYYY (e.g., 2025-2029) or YYYY-YY (e.g., 2026-27).';
    } else {
      const startYear = Number(match[1]);
      const endRaw = match[2] ?? '';
      const expectedShort1 = String((startYear + 1) % 100).padStart(2, '0');
      const expectedFull1 = String(startYear + 1);
      const expectedFull4 = String(startYear + ACADEMIC_YEAR_SPAN_YEARS);
      const isValidShort1 = endRaw.length === 2 && endRaw === expectedShort1;
      const isValidFull =
        endRaw.length === 4 &&
        (endRaw === expectedFull4 || endRaw === expectedFull1);
      if (!isValidShort1 && !isValidFull) {
        errors.academicYear = `Use a 4-year span (${startYear}-${expectedFull4}) or ${startYear}-${expectedShort1}.`;
      }
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    normalized,
  };
}

export function getProfileInitials(studentName?: string): string {
  const trimmed = studentName?.trim();
  if (!trimmed) {
    return 'ST';
  }

  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return (parts[0]?.slice(0, 2) ?? 'ST').toUpperCase();
  }

  const first = parts[0]?.[0] ?? '';
  const last = parts[parts.length - 1]?.[0] ?? '';
  return `${first}${last}`.toUpperCase() || 'ST';
}
