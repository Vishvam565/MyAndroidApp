import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useState } from 'react';

import {
  createStudentProfile,
  getActiveProfile,
  resetStudentProfile,
  updateAttendanceThreshold,
  updateStudentProfile,
} from '@/services';
import type { StudentProfile, StudentProfileInput } from '@/types';

interface LiveProfileSnapshot {
  profile: StudentProfile | null;
  error: string | null;
}

export interface UseStudentProfileResult {
  profile: StudentProfile | null;
  isLoading: boolean;
  loadError: string | null;
  isSaving: boolean;
  mutationError: string | null;
  clearMutationError: () => void;
  createProfile: (input: StudentProfileInput) => Promise<StudentProfile>;
  updateProfile: (input: StudentProfileInput) => Promise<StudentProfile>;
  updateThreshold: (targetPercentage: number) => Promise<StudentProfile>;
  resetProfile: () => Promise<void>;
}

export function useStudentProfile(): UseStudentProfileResult {
  const [isSaving, setIsSaving] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const snapshot = useLiveQuery<LiveProfileSnapshot | undefined>(async () => {
    try {
      const profile = await getActiveProfile();
      return { profile, error: null };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to read student profile from IndexedDB.';
      return { profile: null, error: message };
    }
  }, []);

  const clearMutationError = useCallback(() => {
    setMutationError(null);
  }, []);

  const createProfile = useCallback(async (input: StudentProfileInput) => {
    setIsSaving(true);
    setMutationError(null);
    try {
      return await createStudentProfile(input);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save student profile.';
      setMutationError(message);
      throw err;
    } finally {
      setIsSaving(false);
    }
  }, []);

  const updateProfile = useCallback(async (input: StudentProfileInput) => {
    setIsSaving(true);
    setMutationError(null);
    try {
      return await updateStudentProfile(input);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to update student profile.';
      setMutationError(message);
      throw err;
    } finally {
      setIsSaving(false);
    }
  }, []);

  const resetProfile = useCallback(async () => {
    setIsSaving(true);
    setMutationError(null);
    try {
      await resetStudentProfile();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to reset student profile.';
      setMutationError(message);
      throw err;
    } finally {
      setIsSaving(false);
    }
  }, []);

  const updateThreshold = useCallback(async (targetPercentage: number) => {
    setIsSaving(true);
    setMutationError(null);
    try {
      return await updateAttendanceThreshold(targetPercentage);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to update attendance threshold.';
      setMutationError(message);
      throw err;
    } finally {
      setIsSaving(false);
    }
  }, []);

  return {
    profile: snapshot?.profile ?? null,
    isLoading: snapshot === undefined,
    loadError: snapshot?.error ?? null,
    isSaving,
    mutationError,
    clearMutationError,
    createProfile,
    updateProfile,
    updateThreshold,
    resetProfile,
  };
}
