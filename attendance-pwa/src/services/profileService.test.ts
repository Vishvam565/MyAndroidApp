import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/database';
import { validateStudentProfileInput } from '@/utils';

import {
  createStudentProfile,
  DuplicateProfileError,
  getActiveProfile,
  ProfileNotFoundError,
  ProfileValidationError,
  resetStudentProfile,
  updateStudentProfile,
} from './profileService';

describe('Student Onboarding profileService & validation', () => {
  beforeEach(async () => {
    await db.open();
    await db.profiles.clear();
  });

  it('validates required fields while keeping studentName optional', () => {
    const invalid = validateStudentProfileInput({
      studentName: '',
      collegeName: '',
      department: 'C',
      semester: '',
      division: '',
      batch: '',
      academicYear: '2026',
    });

    expect(invalid.isValid).toBe(false);
    expect(invalid.errors.studentName).toBeUndefined();
    expect(invalid.errors.collegeName).toBeDefined();
    expect(invalid.errors.department).toBeDefined();
    expect(invalid.errors.semester).toBeDefined();
    expect(invalid.errors.division).toBeDefined();
    expect(invalid.errors.batch).toBeDefined();
    expect(invalid.errors.academicYear).toBeDefined();

    const validWithoutName = validateStudentProfileInput({
      studentName: '   ',
      collegeName: 'MIT Pune',
      department: 'Computer Engineering',
      semester: 'Semester 5',
      division: 'A',
      batch: 'B1',
      academicYear: '2026-27',
    });

    expect(validWithoutName.isValid).toBe(true);
    expect(validWithoutName.normalized.studentName).toBeUndefined();
  });

  it('saves profile in Dexie, persists across reopen, and prevents duplicates unless reset', async () => {
    const created = await createStudentProfile({
      studentName: 'Aarav Mehta',
      collegeName: 'National Institute of Technology',
      department: 'Computer Science',
      semester: 'Semester 5',
      division: 'A',
      batch: 'B1',
      academicYear: '2026-27',
    });

    expect(created.onboardingCompleted).toBe(true);
    expect(created.collegeName).toBe('National Institute of Technology');

    // Simulate app refresh by closing and reopening Dexie IndexedDB connection
    db.close();
    const persisted = await getActiveProfile();

    expect(persisted).not.toBeNull();
    expect(persisted?.studentName).toBe('Aarav Mehta');
    expect(persisted?.department).toBe('Computer Science');
    expect(persisted?.semester).toBe('Semester 5');
    expect(persisted?.division).toBe('A');
    expect(persisted?.batch).toBe('B1');
    expect(persisted?.academicYear).toBe('2026-27');

    // Attempting to create another profile without reset must fail
    await expect(
      createStudentProfile({
        collegeName: 'Another College',
        department: 'IT',
        semester: 'Semester 6',
        division: 'B',
        batch: 'B2',
        academicYear: '2026-27',
      }),
    ).rejects.toThrow(DuplicateProfileError);

    expect(await db.profiles.count()).toBe(1);
  });

  it('updates existing profile and persists updated values', async () => {
    await createStudentProfile({
      collegeName: 'NIT Campus',
      department: 'Mechanical',
      semester: 'Semester 3',
      division: 'C',
      batch: 'C2',
      academicYear: '2025-26',
    });

    const updated = await updateStudentProfile({
      studentName: 'Riya Sharma',
      collegeName: 'NIT Campus Updated',
      department: 'Computer Science',
      semester: 'Semester 5',
      division: 'A',
      batch: 'B1',
      academicYear: '2026-27',
    });

    expect(updated.studentName).toBe('Riya Sharma');
    expect(updated.collegeName).toBe('NIT Campus Updated');

    const fetchedAfterEdit = await getActiveProfile();
    expect(fetchedAfterEdit?.studentName).toBe('Riya Sharma');
    expect(fetchedAfterEdit?.semester).toBe('Semester 5');
    expect(fetchedAfterEdit?.division).toBe('A');
    expect(fetchedAfterEdit?.batch).toBe('B1');
    expect(fetchedAfterEdit?.academicYear).toBe('2026-27');
  });

  it('allows creating a new profile only after explicit reset', async () => {
    await createStudentProfile({
      collegeName: 'Old College',
      department: 'Civil',
      semester: 'Semester 2',
      division: 'B',
      batch: 'B3',
      academicYear: '2025-26',
    });

    await resetStudentProfile();
    expect(await getActiveProfile()).toBeNull();

    await expect(
      updateStudentProfile({
        collegeName: 'New College',
        department: 'CSE',
        semester: 'Semester 4',
        division: 'A',
        batch: 'B1',
        academicYear: '2026-27',
      }),
    ).rejects.toThrow(ProfileNotFoundError);

    const recreated = await createStudentProfile({
      collegeName: 'New College',
      department: 'CSE',
      semester: 'Semester 4',
      division: 'A',
      batch: 'B1',
      academicYear: '2026-27',
    });

    expect(recreated.collegeName).toBe('New College');
    expect(await db.profiles.count()).toBe(1);
  });

  it('rejects invalid input at service level', async () => {
    await expect(
      createStudentProfile({
        collegeName: '',
        department: '',
        semester: '',
        division: '',
        batch: '',
        academicYear: 'invalid',
      }),
    ).rejects.toThrow(ProfileValidationError);
  });
});
