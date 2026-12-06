import { DEFAULT_ATTENDANCE_TARGET } from '@/constants';
import type {
  AcademicHoliday,
  AttendanceRecord,
  AttendanceStatus,
  ISODateString,
  StudentProfile,
  Subject,
  TimetableException,
  TimetableSlot,
} from '@/types';
import {
  buildEngineSessionsFromSchedule,
  calculateOverallAttendanceReport,
  getTodayISODate,
  parseISODateLocal,
  shiftISODate,
  type AttendanceEngineSession,
  type AttendanceMetrics,
  type OverallAttendanceReport,
  type SessionCategoryFilter,
  type SubjectAttendanceBreakdown,
} from '@/utils';

export type ReportType =
  'daily' | 'weekly' | 'monthly' | 'subject' | 'theory' | 'practical' | 'custom';

export type ReportRangePreset = 'all' | '7d' | '30d' | 'custom';

export interface ReportQueryConfig {
  reportType: ReportType;
  anchorDateISO?: ISODateString;
  monthISO?: string;
  startDate?: ISODateString;
  endDate?: ISODateString;
  rangePreset?: ReportRangePreset;
  subjectId?: string;
  semesterStartDate?: ISODateString;
}

export interface ResolvedReportPeriod {
  reportType: ReportType;
  title: string;
  label: string;
  startDate?: ISODateString;
  endDate?: ISODateString;
  category: SessionCategoryFilter;
  subjectId?: string;
  isValidDateRange: boolean;
  validationError?: string;
}

export interface ReportStudentInfo {
  studentName: string;
  collegeName: string;
  department: string;
  semester: string;
  division: string;
  batch: string;
  academicYear: string;
  targetPercentage: number;
}

export interface ReportSessionEntry {
  id: string;
  date: ISODateString;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  categoryLabel: 'Theory' | 'Practical';
  status: AttendanceStatus;
  startTime?: string;
  endTime?: string;
}

export interface GeneratedAttendanceReport {
  reportDateISO: ISODateString;
  generatedAtISO: string;
  period: ResolvedReportPeriod;
  student: ReportStudentInfo;
  overall: AttendanceMetrics;
  theory: AttendanceMetrics;
  practical: AttendanceMetrics;
  activeMetrics: AttendanceMetrics;
  subjects: SubjectAttendanceBreakdown[];
  sessions: ReportSessionEntry[];
  engineReport: OverallAttendanceReport;
}

export const REPORT_TYPE_LABELS: Readonly<Record<ReportType, string>> = {
  daily: 'Daily Report',
  weekly: 'Weekly Report',
  monthly: 'Monthly Report',
  subject: 'Subject-Wise Report',
  theory: 'Theory Report',
  practical: 'Practical Report',
  custom: 'Custom Date-Range Report',
};

export function getWeekBoundsISO(anchorDateISO: ISODateString): {
  startDate: ISODateString;
  endDate: ISODateString;
} {
  const anchor = parseISODateLocal(anchorDateISO);
  const day = anchor.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const startDate = shiftISODate(anchorDateISO, diffToMonday);
  const endDate = shiftISODate(startDate, 6);
  return { startDate, endDate };
}

export function getMonthBoundsISO(monthISO: string): {
  startDate: ISODateString;
  endDate: ISODateString;
  monthLabel: string;
} {
  const match = /^(\d{4})-(\d{2})$/.exec(monthISO.trim());
  if (!match) {
    const today = getTodayISODate();
    const fallbackMonth = today.slice(0, 7);
    return getMonthBoundsISO(fallbackMonth);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const safeMonth = Math.min(Math.max(month, 1), 12);
  const lastDay = new Date(year, safeMonth, 0).getDate();
  const paddedMonth = String(safeMonth).padStart(2, '0');
  const startDate = `${year}-${paddedMonth}-01`;
  const endDate = `${year}-${paddedMonth}-${String(lastDay).padStart(2, '0')}`;
  const monthLabel = new Date(year, safeMonth - 1, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
  return { startDate, endDate, monthLabel };
}

function diffDaysInclusive(startISO: ISODateString, endISO: ISODateString): number {
  const start = parseISODateLocal(startISO);
  const end = parseISODateLocal(endISO);
  const ms = end.getTime() - start.getTime();
  return Math.max(0, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function resolvePresetDates(
  preset: ReportRangePreset | undefined,
  todayISO: ISODateString,
  customStart?: ISODateString,
  customEnd?: ISODateString,
  semesterStartDate?: ISODateString,
): {
  startDate?: ISODateString;
  endDate?: ISODateString;
  label: string;
  isValidDateRange: boolean;
  validationError?: string;
} {
  if (preset === '7d') {
    const startDate = shiftISODate(todayISO, -6);
    return {
      startDate,
      endDate: todayISO,
      label: `Last 7 Days (${startDate} to ${todayISO})`,
      isValidDateRange: true,
    };
  }
  if (preset === '30d') {
    const startDate = shiftISODate(todayISO, -29);
    return {
      startDate,
      endDate: todayISO,
      label: `Last 30 Days (${startDate} to ${todayISO})`,
      isValidDateRange: true,
    };
  }
  if (preset === 'custom') {
    if (customStart && customEnd && customStart > customEnd) {
      return {
        startDate: customStart,
        endDate: customEnd,
        label: `${customStart} to ${customEnd}`,
        isValidDateRange: false,
        validationError: 'Start date must be on or before end date.',
      };
    }
    return {
      startDate: customStart || undefined,
      endDate: customEnd || undefined,
      label: `${customStart || 'Start'} to ${customEnd || 'Present'}`,
      isValidDateRange: true,
    };
  }
  return {
    startDate: semesterStartDate,
    endDate: undefined,
    label: semesterStartDate ? `All Term (from ${semesterStartDate})` : 'All Term',
    isValidDateRange: true,
  };
}

export function resolveReportPeriod(
  config: ReportQueryConfig,
  todayISO: ISODateString = getTodayISODate(),
): ResolvedReportPeriod {
  const anchorDate = config.anchorDateISO || todayISO;

  switch (config.reportType) {
    case 'daily':
      return {
        reportType: 'daily',
        title: REPORT_TYPE_LABELS.daily,
        label: anchorDate,
        startDate: anchorDate,
        endDate: anchorDate,
        category: 'ALL',
        isValidDateRange: true,
      };

    case 'weekly': {
      const { startDate, endDate } = getWeekBoundsISO(anchorDate);
      return {
        reportType: 'weekly',
        title: REPORT_TYPE_LABELS.weekly,
        label: `${startDate} to ${endDate}`,
        startDate,
        endDate,
        category: 'ALL',
        isValidDateRange: true,
      };
    }

    case 'monthly': {
      const monthISO = config.monthISO || anchorDate.slice(0, 7);
      const { startDate, endDate, monthLabel } = getMonthBoundsISO(monthISO);
      return {
        reportType: 'monthly',
        title: REPORT_TYPE_LABELS.monthly,
        label: `${monthLabel} (${startDate} to ${endDate})`,
        startDate,
        endDate,
        category: 'ALL',
        isValidDateRange: true,
      };
    }

    case 'subject': {
      const preset = resolvePresetDates(
        config.rangePreset,
        todayISO,
        config.startDate,
        config.endDate,
        config.semesterStartDate,
      );
      return {
        reportType: 'subject',
        title: REPORT_TYPE_LABELS.subject,
        label: preset.label,
        startDate: preset.startDate,
        endDate: preset.endDate,
        category: 'ALL',
        subjectId: config.subjectId && config.subjectId !== 'ALL' ? config.subjectId : undefined,
        isValidDateRange: preset.isValidDateRange,
        validationError: preset.validationError,
      };
    }

    case 'theory': {
      const preset = resolvePresetDates(
        config.rangePreset,
        todayISO,
        config.startDate,
        config.endDate,
        config.semesterStartDate,
      );
      return {
        reportType: 'theory',
        title: REPORT_TYPE_LABELS.theory,
        label: preset.label,
        startDate: preset.startDate,
        endDate: preset.endDate,
        category: 'THEORY',
        isValidDateRange: preset.isValidDateRange,
        validationError: preset.validationError,
      };
    }

    case 'practical': {
      const preset = resolvePresetDates(
        config.rangePreset,
        todayISO,
        config.startDate,
        config.endDate,
        config.semesterStartDate,
      );
      return {
        reportType: 'practical',
        title: REPORT_TYPE_LABELS.practical,
        label: preset.label,
        startDate: preset.startDate,
        endDate: preset.endDate,
        category: 'PRACTICAL',
        isValidDateRange: preset.isValidDateRange,
        validationError: preset.validationError,
      };
    }

    case 'custom': {
      const start = config.startDate || shiftISODate(todayISO, -29);
      const end = config.endDate || todayISO;
      const isValidDateRange = start <= end;
      return {
        reportType: 'custom',
        title: REPORT_TYPE_LABELS.custom,
        label: `${start} to ${end}`,
        startDate: start,
        endDate: end,
        category: 'ALL',
        isValidDateRange,
        validationError: isValidDateRange ? undefined : 'Start date must be on or before end date.',
      };
    }
  }
}

export function normalizeReportStudentInfo(profile?: StudentProfile | null): ReportStudentInfo {
  return {
    studentName: profile?.studentName?.trim() || 'Student',
    collegeName: profile?.collegeName?.trim() || 'Not specified',
    department: profile?.department?.trim() || 'Not specified',
    semester: profile?.semester?.trim() || 'Not specified',
    division: profile?.division?.trim() || '-',
    batch: profile?.batch?.trim() || '-',
    academicYear: profile?.academicYear?.trim() || '-',
    targetPercentage: profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET,
  };
}

function resolvePendingScanWindow(
  period: ResolvedReportPeriod,
  todayISO: ISODateString,
): { anchorDateISO: ISODateString; lookbackDays: number } {
  if (!period.isValidDateRange) {
    return { anchorDateISO: todayISO, lookbackDays: 0 };
  }

  if (period.reportType === 'daily' && period.endDate) {
    return { anchorDateISO: period.endDate, lookbackDays: 0 };
  }

  const effectiveEnd = period.endDate && period.endDate < todayISO ? period.endDate : todayISO;

  if (period.startDate && period.startDate <= effectiveEnd) {
    const span = Math.min(90, diffDaysInclusive(period.startDate, effectiveEnd));
    return { anchorDateISO: effectiveEnd, lookbackDays: span };
  }

  return { anchorDateISO: effectiveEnd, lookbackDays: 30 };
}

function mapSessionsToEntries(
  sessions: readonly AttendanceEngineSession[],
  records: readonly AttendanceRecord[],
  slots: readonly TimetableSlot[],
  subjects: readonly Subject[],
  period: ResolvedReportPeriod,
): ReportSessionEntry[] {
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const slotMap = new Map(slots.map((s) => [s.id, s]));
  const recordById = new Map(records.map((r) => [r.id, r]));

  const start = period.startDate;
  const end = period.endDate;

  const filtered = sessions.filter((s) => {
    if (!period.isValidDateRange) return false;
    if (period.subjectId && s.subjectId !== period.subjectId) return false;
    if (start && s.date < start) return false;
    if (end && s.date > end) return false;
    if (period.category === 'PRACTICAL' && s.slotType !== 'lab') return false;
    if (period.category === 'THEORY' && s.slotType === 'lab') return false;
    return true;
  });

  const entries: ReportSessionEntry[] = filtered.map((session, idx) => {
    const rec = session.id ? recordById.get(session.id) : undefined;
    const slot = rec?.slotId ? slotMap.get(rec.slotId) : undefined;
    const sub = subjectMap.get(session.subjectId);

    return {
      id: session.id ?? `${session.date}_${session.subjectId}_${idx}`,
      date: session.date,
      subjectId: session.subjectId,
      subjectCode: session.subjectCode ?? sub?.code ?? session.subjectId,
      subjectName: session.subjectName ?? sub?.name ?? session.subjectCode ?? 'Subject',
      categoryLabel: session.slotType === 'lab' ? 'Practical' : 'Theory',
      status: session.status,
      startTime: rec?.startTime ?? slot?.startTime,
      endTime: rec?.endTime ?? slot?.endTime,
    };
  });

  return entries.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return (b.startTime ?? '').localeCompare(a.startTime ?? '');
  });
}

export function buildAttendanceReportPayload(params: {
  config: ReportQueryConfig;
  profile?: StudentProfile | null;
  subjects: readonly Subject[];
  slots: readonly TimetableSlot[];
  holidays?: readonly AcademicHoliday[];
  exceptions?: readonly TimetableException[];
  attendanceRecords: readonly AttendanceRecord[];
  semesterStartDate?: ISODateString;
  todayISO?: ISODateString;
  now?: Date;
}): GeneratedAttendanceReport {
  const now = params.now ?? new Date();
  const todayISO = params.todayISO ?? getTodayISODate(now);
  const student = normalizeReportStudentInfo(params.profile);
  const period = resolveReportPeriod(
    {
      ...params.config,
      semesterStartDate: params.config.semesterStartDate ?? params.semesterStartDate,
    },
    todayISO,
  );

  const scanWindow = resolvePendingScanWindow(period, todayISO);
  const engineSessions = buildEngineSessionsFromSchedule({
    attendanceRecords: params.attendanceRecords,
    slots: params.slots,
    subjects: params.subjects,
    holidays: params.holidays,
    exceptions: params.exceptions,
    anchorDateISO: scanWindow.anchorDateISO,
    lookbackDays: scanWindow.lookbackDays,
    semesterStartDate: params.semesterStartDate,
  });

  const engineReport = period.isValidDateRange
    ? calculateOverallAttendanceReport({
        sessions: engineSessions,
        subjects: params.subjects,
        filter: {
          startDate: period.startDate,
          endDate: period.endDate,
          category: period.category,
          subjectId: period.subjectId,
        },
        defaultTargetPercentage: student.targetPercentage,
      })
    : calculateOverallAttendanceReport({
        sessions: [],
        subjects: [],
        defaultTargetPercentage: student.targetPercentage,
      });

  const activeMetrics =
    period.category === 'THEORY'
      ? engineReport.theory
      : period.category === 'PRACTICAL'
        ? engineReport.practical
        : engineReport.overall;

  const sessions = mapSessionsToEntries(
    engineSessions,
    params.attendanceRecords,
    params.slots,
    params.subjects,
    period,
  );

  return {
    reportDateISO: todayISO,
    generatedAtISO: now.toISOString(),
    period,
    student,
    overall: engineReport.overall,
    theory: engineReport.theory,
    practical: engineReport.practical,
    activeMetrics,
    subjects: engineReport.subjects,
    sessions,
    engineReport,
  };
}

function slugifySegment(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function buildReportFilename(
  report: GeneratedAttendanceReport,
  extension: 'pdf' | 'csv',
): string {
  const typeSlug = slugifySegment(report.period.reportType) || 'attendance';
  const cohortSlug = slugifySegment(report.student.semester) || 'report';

  const singleSubject = report.subjects[0];
  let scopePart = report.reportDateISO;
  if (report.period.reportType === 'daily' && report.period.startDate) {
    scopePart = report.period.startDate;
  } else if (
    (report.period.reportType === 'weekly' ||
      report.period.reportType === 'monthly' ||
      report.period.reportType === 'custom') &&
    report.period.startDate &&
    report.period.endDate
  ) {
    scopePart = `${report.period.startDate}-to-${report.period.endDate}`;
  } else if (
    report.period.reportType === 'subject' &&
    singleSubject &&
    report.subjects.length === 1
  ) {
    scopePart = `${slugifySegment(singleSubject.subjectCode)}-${report.reportDateISO}`;
  }

  return `attendanceos-${typeSlug}-report-${scopePart}-${cohortSlug}.${extension}`;
}
