import { describe, expect, it, vi } from 'vitest';

import {
  APPROACHING_THRESHOLD_BUFFER,
  classifyAttendanceWarningSeverity,
} from '@/components/attend/AttendanceWarningIcon';

vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s },
  View: 'View',
}));

vi.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

describe('classifyAttendanceWarningSeverity', () => {
  it('returns unavailable when there are no eligible sessions or non-finite percentage', () => {
    expect(
      classifyAttendanceWarningSeverity({
        percentage: 0,
        threshold: 75,
        hasEligibleSessions: false,
      }),
    ).toBe('unavailable');
    expect(
      classifyAttendanceWarningSeverity({
        percentage: Number.NaN,
        threshold: 75,
        hasEligibleSessions: true,
      }),
    ).toBe('unavailable');
  });

  it('classifies below-target, approaching, and safe statuses using actual threshold', () => {
    expect(
      classifyAttendanceWarningSeverity({
        percentage: 74.9,
        threshold: 75,
        hasEligibleSessions: true,
      }),
    ).toBe('below-target');
    expect(
      classifyAttendanceWarningSeverity({
        percentage: 75,
        threshold: 75,
        hasEligibleSessions: true,
      }),
    ).toBe('approaching');
    expect(
      classifyAttendanceWarningSeverity({
        percentage: 75 + APPROACHING_THRESHOLD_BUFFER - 0.1,
        threshold: 75,
        hasEligibleSessions: true,
      }),
    ).toBe('approaching');
    expect(
      classifyAttendanceWarningSeverity({
        percentage: 75 + APPROACHING_THRESHOLD_BUFFER,
        threshold: 75,
        hasEligibleSessions: true,
      }),
    ).toBe('safe');
  });
});
