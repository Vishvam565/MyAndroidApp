import { DEFAULT_ATTENDANCE_TARGET } from '@/constants';
import type { StudentProfileInput } from '@/types';

export type ProfileFieldName =
  'studentName' | 'collegeName' | 'department' | 'semester' | 'division' | 'batch' | 'academicYear';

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

const ACADEMIC_YEAR_PATTERN = /^(\d{4})-(\d{2}|\d{4})$/;

export function normalizeStudentProfileInput(
  input: StudentProfileInput,
): NormalizedStudentProfileInput {
  const trimmedName = input.studentName?.trim();

  return {
    studentName: trimmedName ? trimmedName : undefined,
    collegeName: input.collegeName.trim(),
    department: input.department.trim(),
    semester: input.semester.trim(),
    division: input.division.trim(),
    batch: input.batch.trim(),
    academicYear: input.academicYear.trim(),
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
  } else if (normalized.semester.length > 30) {
    errors.semester = 'Semester must be 30 characters or fewer.';
  }

  if (!normalized.division) {
    errors.division = 'Enter your division (e.g., A, B, CS-1).';
  } else if (normalized.division.length > 20) {
    errors.division = 'Division must be 20 characters or fewer.';
  }

  if (!normalized.batch) {
    errors.batch = 'Enter your batch (e.g., B1, Batch 2).';
  } else if (normalized.batch.length > 20) {
    errors.batch = 'Batch must be 20 characters or fewer.';
  }

  if (!normalized.academicYear) {
    errors.academicYear = 'Enter the academic year (e.g., 2026-27).';
  } else {
    const match = ACADEMIC_YEAR_PATTERN.exec(normalized.academicYear);
    if (!match) {
      errors.academicYear = 'Use format YYYY-YY or YYYY-YYYY (e.g., 2026-27).';
    } else {
      const startYear = Number(match[1]);
      const endRaw = match[2] ?? '';
      const expectedShort = String((startYear + 1) % 100).padStart(2, '0');
      const expectedFull = String(startYear + 1);
      if (
        (endRaw.length === 2 && endRaw !== expectedShort) ||
        (endRaw.length === 4 && endRaw !== expectedFull)
      ) {
        errors.academicYear = `Academic year end should follow ${startYear}-${expectedShort}.`;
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
