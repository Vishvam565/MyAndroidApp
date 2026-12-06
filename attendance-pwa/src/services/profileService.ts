import { ACTIVE_PROFILE_ID } from '@/constants';
import { db, ensureDatabaseInitialized } from '@/database';
import type { StudentProfile, StudentProfileInput } from '@/types';
import { type ProfileFieldErrors, validateStudentProfileInput } from '@/utils';

export class DuplicateProfileError extends Error {
  constructor(
    message = 'A student profile already exists. Edit the existing profile or reset it explicitly.',
  ) {
    super(message);
    this.name = 'DuplicateProfileError';
  }
}

export class ProfileNotFoundError extends Error {
  constructor(message = 'No student profile found. Complete onboarding first.') {
    super(message);
    this.name = 'ProfileNotFoundError';
  }
}

export class ProfileValidationError extends Error {
  readonly fieldErrors: ProfileFieldErrors;

  constructor(fieldErrors: ProfileFieldErrors, message = 'Please fix the highlighted fields.') {
    super(message);
    this.name = 'ProfileValidationError';
    this.fieldErrors = fieldErrors;
  }
}

export async function getActiveProfile(): Promise<StudentProfile | null> {
  await ensureDatabaseInitialized();

  const direct = await db.profiles.get(ACTIVE_PROFILE_ID);
  if (direct) {
    return direct;
  }

  const first = await db.profiles.toCollection().first();
  return first ?? null;
}

export async function createStudentProfile(input: StudentProfileInput): Promise<StudentProfile> {
  const validation = validateStudentProfileInput(input);
  if (!validation.isValid) {
    throw new ProfileValidationError(validation.errors);
  }

  await ensureDatabaseInitialized();

  return db.transaction('rw', db.profiles, async () => {
    const existingCount = await db.profiles.count();
    if (existingCount > 0) {
      throw new DuplicateProfileError();
    }

    const now = new Date().toISOString();
    const profile: StudentProfile = {
      id: ACTIVE_PROFILE_ID,
      studentName: validation.normalized.studentName,
      collegeName: validation.normalized.collegeName,
      department: validation.normalized.department,
      semester: validation.normalized.semester,
      division: validation.normalized.division,
      batch: validation.normalized.batch,
      academicYear: validation.normalized.academicYear,
      defaultTargetPercentage: validation.normalized.defaultTargetPercentage,
      onboardingCompleted: true,
      createdAt: now,
      updatedAt: now,
    };

    await db.profiles.add(profile);
    return profile;
  });
}

export async function updateStudentProfile(input: StudentProfileInput): Promise<StudentProfile> {
  const validation = validateStudentProfileInput(input);
  if (!validation.isValid) {
    throw new ProfileValidationError(validation.errors);
  }

  await ensureDatabaseInitialized();

  return db.transaction('rw', db.profiles, async () => {
    const existing =
      (await db.profiles.get(ACTIVE_PROFILE_ID)) ?? (await db.profiles.toCollection().first());

    if (!existing) {
      throw new ProfileNotFoundError();
    }

    const updated: StudentProfile = {
      ...existing,
      studentName: validation.normalized.studentName,
      collegeName: validation.normalized.collegeName,
      department: validation.normalized.department,
      semester: validation.normalized.semester,
      division: validation.normalized.division,
      batch: validation.normalized.batch,
      academicYear: validation.normalized.academicYear,
      defaultTargetPercentage: validation.normalized.defaultTargetPercentage,
      onboardingCompleted: true,
      updatedAt: new Date().toISOString(),
    };

    await db.profiles.put(updated);
    return updated;
  });
}

export async function resetStudentProfile(): Promise<void> {
  await ensureDatabaseInitialized();
  await db.transaction('rw', db.profiles, async () => {
    await db.profiles.clear();
  });
}

export async function updateAttendanceThreshold(targetPercentage: number): Promise<StudentProfile> {
  const clamped = Math.min(95, Math.max(50, Math.round(targetPercentage)));
  await ensureDatabaseInitialized();

  return db.transaction('rw', [db.profiles, db.subjects], async () => {
    const existing =
      (await db.profiles.get(ACTIVE_PROFILE_ID)) ?? (await db.profiles.toCollection().first());

    if (!existing) {
      throw new ProfileNotFoundError();
    }

    const now = new Date().toISOString();
    const updated: StudentProfile = {
      ...existing,
      defaultTargetPercentage: clamped,
      updatedAt: now,
    };
    await db.profiles.put(updated);

    // Sync subjects using the default threshold
    const subjects = await db.subjects.toArray();
    if (subjects.length > 0) {
      await db.subjects.bulkPut(
        subjects.map((sub) => ({
          ...sub,
          targetPercentage: clamped,
          updatedAt: now,
        })),
      );
    }

    return updated;
  });
}
