import type {
  AcademicHoliday,
  AttendanceRecord,
  AttendanceStatus,
  AppPersistedState,
  Semester,
  StudentProfile,
  TimetableException,
} from '@/types/domain';
import {
  buildEngineSessionsFromSchedule,
  calculateOverallAttendanceReport,
  computeSemesterLookbackDays,
  type AttendanceEngineSession,
  type SessionCategoryFilter,
} from '@/utils/attendanceCalculationEngine';
import {
  buildAttendanceWarnings,
  type AttendanceWarningItem,
} from '@/utils/attendanceWarnings';

export type ReportStatusFilter = 'ALL' | AttendanceStatus;

export interface AttendanceReportFilters {
  academicYear: string;
  semesterId: string;
  startDate: string;
  endDate: string;
  subjectId: string;
  category: SessionCategoryFilter;
  status: ReportStatusFilter;
}

export interface AttendanceReportSession extends AttendanceEngineSession {
  semesterName: string;
  dayLabel: string;
  startTime?: string;
  endTime?: string;
  room?: string;
  batch?: string;
  notes?: string;
}

export interface AttendanceReportHolidaySummary {
  id: string;
  date: string;
  title: string;
  semesterName: string;
}

export interface AttendanceReportCancelledSummary {
  date: string;
  subjectCode: string;
  subjectName: string;
  startTime?: string;
  endTime?: string;
  reason?: string;
  source: 'attendance' | 'exception';
}

export interface AttendanceReportSubjectWarningSummary {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  targetPercentage: number;
  unmarkedCount: number;
  noData: boolean;
}

export interface AttendanceReportData {
  filters: AttendanceReportFilters;
  generatedAtISO: string;
  student: StudentProfile | null;
  semesterLabels: string[];
  reportPeriodLabel: string;
  totalScheduledClasses: number;
  attendance: ReturnType<typeof calculateOverallAttendanceReport>;
  sessions: AttendanceReportSession[];
  warnings: AttendanceWarningItem[];
  subjectNoticeSummaries: AttendanceReportSubjectWarningSummary[];
  holidays: AttendanceReportHolidaySummary[];
  cancelledEntries: AttendanceReportCancelledSummary[];
}

export const DEFAULT_REPORT_FILTERS: AttendanceReportFilters = {
  academicYear: 'ALL',
  semesterId: 'ALL',
  startDate: '',
  endDate: '',
  subjectId: 'ALL',
  category: 'ALL',
  status: 'ALL',
};

export function academicYearForSemester(
  semester: Semester,
  profile: StudentProfile | null,
  activeSemesterId?: string,
): string {
  const embeddedYear = semester.name.match(/\b20\d{2}[-–](?:20)?\d{2}\b/)?.[0];
  if (embeddedYear) return embeddedYear.replace('–', '-');
  if (semester.id === activeSemesterId && profile?.academicYear) {
    return profile.academicYear;
  }
  return 'Unspecified';
}

export function buildAttendanceReport(
  state: AppPersistedState,
  filters: AttendanceReportFilters,
  options: { todayISO: string; generatedAt?: Date },
): AttendanceReportData {
  const rawActiveSemesters = state.semesters.filter((semester) => !semester.deletedAt);
  const nonDeletedSubjects = state.subjects.filter((subject) => !subject.deletedAt);
  const nonDeletedRecords = state.attendanceRecords.filter((record) => !record.deletedAt);

  // If no active semester document exists yet (or legacy data omitted one), synthesize
  // fallback scopes for every referenced semesterId rather than dropping user subjects/records.
  const fallbackSemesterIds = Array.from(
    new Set([
      ...nonDeletedSubjects.map((s) => s.semesterId || 'current-semester'),
      ...nonDeletedRecords.map((r) => r.semesterId || 'current-semester'),
    ]),
  );
  const activeSemesters: Semester[] =
    rawActiveSemesters.length > 0
      ? rawActiveSemesters
      : fallbackSemesterIds.map((semId, idx) => ({
          id: semId,
          name: state.profile?.semester || (idx === 0 ? 'Current Semester' : semId),
          startDate: '1970-01-01',
          endDate: '2999-12-31',
          isActive: idx === 0,
          createdAt: options.todayISO,
          updatedAt: options.todayISO,
        }));
  const activeSemesterId = activeSemesters.find((s) => s.isActive)?.id;

  let semesters = activeSemesters.filter((semester) => {
    if (filters.semesterId !== 'ALL' && semester.id !== filters.semesterId) return false;
    return (
      filters.academicYear === 'ALL' ||
      academicYearForSemester(semester, state.profile, activeSemesterId) ===
        filters.academicYear
    );
  });
  if (
    semesters.length === 0 &&
    filters.semesterId !== 'ALL' &&
    filters.academicYear === 'ALL' &&
    activeSemesters.length > 0
  ) {
    const fallbackSem = activeSemesters.find((s) => s.isActive) ?? activeSemesters[0];
    if (fallbackSem) {
      semesters = [fallbackSem];
    }
  }

  const semesterIds = new Set(semesters.map((semester) => semester.id));
  const semesterNameById = new Map(semesters.map((semester) => [semester.id, semester.name]));

  const slots = state.slots.filter(
    (slot) => semesterIds.has(slot.semesterId) && !slot.deletedAt && slot.isVerified !== false,
  );
  const slotsById = new Map(slots.map((slot) => [slot.id, slot]));
  const slotIds = new Set(slots.map((slot) => slot.id));

  const records = state.attendanceRecords.filter(
    (record) =>
      !record.deletedAt &&
      (semesterIds.has(record.semesterId) || slotIds.has(record.slotId)),
  );
  const recordsById = new Map(records.map((record) => [record.id, record]));

  const referencedSubjectIds = new Set<string>();
  for (const slot of slots) referencedSubjectIds.add(slot.subjectId);
  for (const record of records) referencedSubjectIds.add(record.subjectId);

  const subjects = state.subjects.filter(
    (subject) =>
      !subject.deletedAt &&
      (semesterIds.has(subject.semesterId) || referencedSubjectIds.has(subject.id)),
  );
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const activeHolidays: AcademicHoliday[] = state.holidays.filter(
    (holiday) => !holiday.deletedAt && (!holiday.semesterId || semesterIds.has(holiday.semesterId)),
  );
  const activeExceptions: TimetableException[] = state.exceptions.filter(
    (ex) => !ex.deletedAt && semesterIds.has(ex.semesterId),
  );

  const sessionSets = semesters.map((semester) => {
    const effectiveStart =
      filters.startDate && filters.startDate > semester.startDate
        ? filters.startDate
        : semester.startDate;
    const effectiveEnd =
      filters.endDate && semester.endDate
        ? filters.endDate < semester.endDate
          ? filters.endDate
          : semester.endDate
        : filters.endDate || semester.endDate || undefined;
    const semesterSlots = slots.filter((slot) => slot.semesterId === semester.id);
    const semesterSlotIds = new Set(semesterSlots.map((slot) => slot.id));
    const semesterSubjects = subjects.filter(
      (subject) =>
        subject.semesterId === semester.id ||
        semesterSlots.some((slot) => slot.subjectId === subject.id),
    );
    const semesterRecords = records.filter(
      (record) =>
        (record.semesterId === semester.id || semesterSlotIds.has(record.slotId)) &&
        record.date >= effectiveStart &&
        (!effectiveEnd || record.date <= effectiveEnd),
    );
    const semesterHolidays = activeHolidays.filter(
      (holiday) =>
        (!holiday.semesterId || holiday.semesterId === semester.id) &&
        holiday.date >= effectiveStart &&
        (!effectiveEnd || holiday.date <= effectiveEnd),
    );
    const semesterExceptions = activeExceptions.filter(
      (exception) =>
        exception.semesterId === semester.id &&
        exception.date >= effectiveStart &&
        (!effectiveEnd || exception.date <= effectiveEnd),
    );

    const endCursor =
      effectiveEnd && effectiveEnd < options.todayISO ? effectiveEnd : options.todayISO;
    const lookbackFromRange = computeSemesterLookbackDays(
      endCursor,
      effectiveStart || undefined,
      365,
      3660,
    );

    const generated = buildEngineSessionsFromSchedule({
      attendanceRecords: semesterRecords,
      slots: semesterSlots,
      subjects: semesterSubjects,
      semesters: [semester],
      holidays: semesterHolidays,
      exceptions: semesterExceptions,
      anchorDateISO: endCursor,
      lookbackDays: lookbackFromRange,
      semesterStartDate: effectiveStart,
      filters: { division: state.profile?.division, batch: state.profile?.batch },
    });

    const exceptionByDateAndSlot = new Map<string, TimetableException>();
    for (const ex of semesterExceptions) {
      if (ex.slotId) {
        exceptionByDateAndSlot.set(`${ex.date}__${ex.slotId}`, ex);
      }
      exceptionByDateAndSlot.set(`${ex.date}__${ex.id}`, ex);
    }

    const semesterName = semester.name;
    return generated.map((session) => {
      const record = session.id ? recordsById.get(session.id) : undefined;
      const pendingSlotId = session.id?.startsWith('pending__')
        ? session.id.split('__').slice(2).join('__')
        : undefined;
      const resolvedSlotId = record?.slotId ?? pendingSlotId;
      const slot = resolvedSlotId ? slotsById.get(resolvedSlotId) : undefined;
      const exception = resolvedSlotId
        ? exceptionByDateAndSlot.get(`${session.date}__${resolvedSlotId}`)
        : undefined;

      return {
        ...session,
        semesterName,
        dayLabel: new Date(`${session.date}T00:00:00Z`).toLocaleDateString('en-US', {
          weekday: 'short',
          timeZone: 'UTC',
        }),
        startTime: exception?.newStartTime ?? record?.startTime ?? slot?.startTime,
        endTime: exception?.newEndTime ?? record?.endTime ?? slot?.endTime,
        room: exception?.newRoom ?? slot?.room,
        batch: exception?.batch ?? slot?.batch,
        notes: record?.notes,
      };
    });
  });

  const dateRangeIsValid =
    !filters.startDate || !filters.endDate || filters.startDate <= filters.endDate;
  let sessions = dateRangeIsValid ? sessionSets.flat() : [];
  if (filters.startDate) sessions = sessions.filter((session) => session.date >= filters.startDate);
  if (filters.endDate) sessions = sessions.filter((session) => session.date <= filters.endDate);
  if (filters.status !== 'ALL') {
    sessions = sessions.filter((session) => session.status === filters.status);
  }

  const subjectsInSelection =
    filters.subjectId === 'ALL'
      ? subjects
      : subjects.filter((subject) => subject.id === filters.subjectId);

  const attendance = calculateOverallAttendanceReport({
    sessions,
    subjects: subjectsInSelection,
    filter: {
      startDate: filters.startDate || undefined,
      endDate: filters.endDate || undefined,
      category: filters.category,
      subjectId: filters.subjectId === 'ALL' ? undefined : filters.subjectId,
    },
    defaultTargetPercentage: state.profile?.defaultTargetPercentage,
  });

  const enrichedSessions: AttendanceReportSession[] = sessions
    .filter((session) => filters.subjectId === 'ALL' || session.subjectId === filters.subjectId)
    .filter(
      (session) =>
        filters.category === 'ALL' ||
        (filters.category === 'PRACTICAL'
          ? session.slotType === 'lab'
          : session.slotType !== 'lab'),
    )
    .map((session) => ({
      ...session,
      semesterName:
        semesterNameById.get(
          recordsById.get(session.id ?? '')?.semesterId ??
            slots.find((slot) => slot.id === session.id)?.semesterId ??
            '',
        ) ?? session.semesterName,
    }))
    // Chronological order (oldest date & earliest class first)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.startTime ?? '').localeCompare(b.startTime ?? '') ||
        (a.subjectCode ?? '').localeCompare(b.subjectCode ?? ''),
    );

  const defaultThreshold = state.profile?.defaultTargetPercentage ?? 75;
  const warnings = buildAttendanceWarnings(attendance, defaultThreshold);
  const subjectNoticeSummaries: AttendanceReportSubjectWarningSummary[] = attendance.subjects
    .filter(
      (sub) =>
        sub.overall.pendingCount > 0 ||
        (!sub.overall.hasEligibleSessions && sub.overall.cancelledCount === 0),
    )
    .map((sub) => ({
      subjectId: sub.subjectId,
      subjectCode: sub.subjectCode,
      subjectName: sub.subjectName,
      targetPercentage: sub.targetPercentage,
      unmarkedCount: sub.overall.pendingCount,
      noData: !sub.overall.hasEligibleSessions,
    }));

  const semesterById = new Map(semesters.map((semester) => [semester.id, semester]));
  const earliestSemesterStart = semesters.length > 0
    ? semesters.map((s) => s.startDate).sort()[0]
    : undefined;
  const latestSemesterEnd = semesters.length > 0
    ? semesters.map((s) => s.endDate).sort().slice(-1)[0]
    : undefined;

  const holidays: AttendanceReportHolidaySummary[] = activeHolidays
    .filter((h) => {
      const sem = h.semesterId ? semesterById.get(h.semesterId) : undefined;
      const semStart = sem?.startDate ?? earliestSemesterStart;
      const semEnd = sem?.endDate ?? latestSemesterEnd;
      return (!semStart || h.date >= semStart) && (!semEnd || h.date <= semEnd);
    })
    .filter((h) => !filters.startDate || h.date >= filters.startDate)
    .filter((h) => !filters.endDate || h.date <= filters.endDate)
    .map((h) => ({
      id: h.id,
      date: h.date,
      title: h.title || 'Academic Holiday',
      semesterName: semesterNameById.get(h.semesterId) ?? 'Semester',
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const cancelledEntries: AttendanceReportCancelledSummary[] = [];
  const seenCancelKeys = new Set<string>();
  for (const s of enrichedSessions) {
    if (s.status !== 'CANCELLED') continue;
    const k = `${s.date}__${s.subjectId}__${s.startTime ?? ''}`;
    seenCancelKeys.add(k);
    cancelledEntries.push({
      date: s.date,
      subjectCode: s.subjectCode ?? '',
      subjectName: s.subjectName ?? 'Class',
      startTime: s.startTime,
      endTime: s.endTime,
      reason: s.notes,
      source: 'attendance',
    });
  }
  for (const ex of activeExceptions) {
    if (ex.type !== 'cancelled') continue;
    const sem = semesterById.get(ex.semesterId);
    const semStart = sem?.startDate ?? earliestSemesterStart;
    const semEnd = sem?.endDate ?? latestSemesterEnd;
    if (semStart && ex.date < semStart) continue;
    if (semEnd && ex.date > semEnd) continue;
    if (filters.startDate && ex.date < filters.startDate) continue;
    if (filters.endDate && ex.date > filters.endDate) continue;
    const slot = ex.slotId ? slotsById.get(ex.slotId) : undefined;
    const subj = ex.subjectId
      ? subjectMap.get(ex.subjectId)
      : slot?.subjectId
        ? subjectMap.get(slot.subjectId)
        : undefined;
    const startTime = slot?.startTime;
    const endTime = slot?.endTime;
    const k = `${ex.date}__${subj?.id ?? ex.subjectId ?? ''}__${startTime ?? ''}`;
    if (seenCancelKeys.has(k)) continue;
    seenCancelKeys.add(k);
    cancelledEntries.push({
      date: ex.date,
      subjectCode: subj?.code ?? '',
      subjectName: subj?.name ?? 'Scheduled Session',
      startTime,
      endTime,
      reason: ex.reason,
      source: 'exception',
    });
  }
  cancelledEntries.sort(
    (a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? ''),
  );

  const reportPeriodLabel = (() => {
    if (filters.startDate || filters.endDate) {
      const boundStart =
        semesters.length === 1 &&
        filters.startDate &&
        filters.startDate < semesters[0].startDate
          ? semesters[0].startDate
          : filters.startDate || (semesters[0]?.startDate ?? 'Start');
      const boundEnd =
        semesters.length === 1 &&
        filters.endDate &&
        semesters[0].endDate &&
        filters.endDate > semesters[0].endDate
          ? semesters[0].endDate
          : filters.endDate || options.todayISO;
      return `${boundStart} – ${boundEnd}`;
    }
    if (semesters.length === 1) {
      return `${semesters[0].startDate} – ${semesters[0].endDate}`;
    }
    if (semesters.length > 1) {
      const sortedStarts = semesters.map((s) => s.startDate).sort();
      const sortedEnds = semesters.map((s) => s.endDate).sort();
      return `${sortedStarts[0]} – ${sortedEnds[sortedEnds.length - 1]}`;
    }
    return 'Entire Semester';
  })();

  return {
    filters,
    generatedAtISO: (options.generatedAt ?? new Date()).toISOString(),
    student: state.profile,
    semesterLabels: semesters.map((semester) => semester.name),
    reportPeriodLabel,
    totalScheduledClasses: enrichedSessions.length,
    attendance,
    sessions: enrichedSessions,
    warnings,
    subjectNoticeSummaries,
    holidays,
    cancelledEntries,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) =>
    ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character] ?? character,
  );
}

function formatReadableDate(isoDate: string): string {
  const parsed = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return isoDate;
  return new Date(parsed).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function percentageBadge(metrics: {
  hasEligibleSessions: boolean;
  percentage: number;
  isOnTrack: boolean;
  targetPercentage: number;
}): string {
  if (!metrics.hasEligibleSessions) {
    return '<span class="pct-pill pct-muted">—</span>';
  }
  const nearTarget = !metrics.isOnTrack && metrics.percentage >= metrics.targetPercentage - 5;
  const cls = metrics.isOnTrack ? 'pct-ok' : nearTarget ? 'pct-warn' : 'pct-bad';
  return `<span class="pct-pill ${cls}">${metrics.percentage.toFixed(2)}%</span>`;
}

function formatStatusBadge(status: AttendanceStatus): string {
  if (status === 'PRESENT') {
    return '<span class="status-pill st-ok">&#10003; Present</span>';
  }
  if (status === 'ABSENT') {
    return '<span class="status-pill st-bad">&#10005; Absent</span>';
  }
  if (status === 'CANCELLED') {
    return '<span class="status-pill st-muted">Cancelled</span>';
  }
  return '<span class="status-pill st-muted">Not Marked</span>';
}

function formatSplitCell(metrics: {
  hasEligibleSessions: boolean;
  presentCount: number;
  totalEligibleSessions: number;
  percentage: number;
}): string {
  if (!metrics.hasEligibleSessions) return '-';
  return `${metrics.presentCount} / ${metrics.totalEligibleSessions} (${metrics.percentage.toFixed(2)}%)`;
}

export function buildAttendanceReportHtml(report: AttendanceReportData): string {
  const profile = report.student;
  const metrics = report.attendance.overall;
  const generatedFormatted = escapeHtml(new Date(report.generatedAtISO).toLocaleString());
  const generatedDateShort = escapeHtml(formatReadableDate(report.generatedAtISO.slice(0, 10)));

  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringPct = metrics.hasEligibleSessions ? Math.min(100, Math.max(0, metrics.percentage)) : 0;
  const ringDashOffset = ringCircumference * (1 - ringPct / 100);
  const ringColor = !metrics.hasEligibleSessions
    ? '#94a3b8'
    : metrics.isOnTrack
      ? '#34d399'
      : '#f87171';
  const standingText = !metrics.hasEligibleSessions
    ? 'No Conducted Data'
    : metrics.isOnTrack
      ? '&#10003; Good Standing'
      : '! Below Target';
  const standingCls = !metrics.hasEligibleSessions
    ? 'standing-muted'
    : metrics.isOnTrack
      ? 'standing-ok'
      : 'standing-bad';

  const subjectRows = report.attendance.subjects
    .map((subject) => {
      const all = subject.overall;
      return `<tr>
        <td>${escapeHtml(subject.subjectName)}</td>
        <td class="code-cell">${escapeHtml(subject.subjectCode || '—')}</td>
        <td class="num">${all.totalEligibleSessions}</td>
        <td class="num">${all.presentCount}</td>
        <td class="num">${all.absentCount}</td>
        <td class="num">${all.cancelledCount}</td>
        <td class="num">${all.pendingCount}</td>
        <td class="num">${percentageBadge(all)}</td>
      </tr>`;
    })
    .join('');

  const splitRows = report.attendance.subjects
    .map((subject) => `<tr>
        <td><b>${escapeHtml(subject.subjectCode || subject.subjectName)}</b> · ${escapeHtml(subject.subjectName)}</td>
        <td class="num">${formatSplitCell(subject.theory)}</td>
        <td class="num">${formatSplitCell(subject.practical)}</td>
      </tr>`)
    .join('');

  const warningItemsHtml: string[] = [];
  for (const w of report.warnings) {
    const dotCls = w.percentage < w.threshold - 10 ? 'dot-red' : 'dot-amber';
    warningItemsHtml.push(
      `<li><span class="warn-dot ${dotCls}">!</span><span><b>${escapeHtml(w.label)}:</b> ${escapeHtml(w.explanation)} ${escapeHtml(w.recoveryHint)}</span></li>`,
    );
  }
  for (const notice of report.subjectNoticeSummaries) {
    const parts: string[] = [];
    if (notice.noData) parts.push('No conducted attendance recorded');
    if (notice.unmarkedCount > 0) {
      parts.push(`${notice.unmarkedCount} Not Marked class${notice.unmarkedCount === 1 ? '' : 'es'}`);
    }
    warningItemsHtml.push(
      `<li><span class="warn-dot dot-blue">i</span><span><b>${escapeHtml(notice.subjectCode || notice.subjectName)}:</b> ${escapeHtml(parts.join(' · '))}.</span></li>`,
    );
  }

  const holidayAndCancelItems: string[] = [];
  for (const h of report.holidays) {
    holidayAndCancelItems.push(
      `<li><span class="hc-tag hc-hol">Holiday</span> <b>${escapeHtml(formatReadableDate(h.date))}</b> (${escapeHtml(h.title)})</li>`,
    );
  }
  for (const c of report.cancelledEntries) {
    const subjLabel = [c.subjectCode, c.subjectName].filter(Boolean).join(' · ');
    const reasonLabel = c.reason ? ` (${c.reason})` : '';
    holidayAndCancelItems.push(
      `<li><span class="hc-tag hc-can">Cancelled</span> <b>${escapeHtml(formatReadableDate(c.date))}</b> — ${escapeHtml(subjLabel)}${escapeHtml(reasonLabel)}</li>`,
    );
  }

  const historyRows = report.sessions
    .map((session) => {
      const typeLabel =
        session.slotType === 'lab'
          ? 'Lab'
          : session.slotType === 'tutorial'
            ? 'Tutorial'
            : session.slotType === 'activity'
              ? 'Activity'
              : 'Theory';
      return `<tr>
        <td>${escapeHtml(formatReadableDate(session.date))}</td>
        <td>${escapeHtml(session.dayLabel)}</td>
        <td>${escapeHtml(session.subjectCode || '—')}</td>
        <td>${escapeHtml(session.subjectName || 'Scheduled Session')}</td>
        <td>${typeLabel}</td>
        <td>${escapeHtml(session.startTime || '—')}</td>
        <td>${escapeHtml(session.endTime || '—')}</td>
        <td>${escapeHtml(session.room || '—')}</td>
        <td>${escapeHtml(session.batch || '—')}</td>
        <td>${formatStatusBadge(session.status)}</td>
      </tr>`;
    })
    .join('');

  // Strict privacy & branding rules: ONLY AttendanceOS branding; NEVER output institute/college name; omit unavailable optional profile fields.
  const studentFields: string[] = [];
  if (profile?.studentName) {
    studentFields.push(`<div class="kv"><span>Student Name</span><b>${escapeHtml(profile.studentName)}</b></div>`);
  }
  const semesterLabel = report.semesterLabels.join(', ') || profile?.semester;
  if (semesterLabel) {
    studentFields.push(`<div class="kv"><span>Semester</span><b>${escapeHtml(semesterLabel)}</b></div>`);
  }
  if (profile?.division) {
    studentFields.push(`<div class="kv"><span>Division</span><b>${escapeHtml(profile.division)}</b></div>`);
  }
  if (profile?.batch) {
    studentFields.push(`<div class="kv"><span>Batch</span><b>${escapeHtml(profile.batch)}</b></div>`);
  }
  if (profile?.department) {
    studentFields.push(`<div class="kv"><span>Course / Branch</span><b>${escapeHtml(profile.department)}</b></div>`);
  }
  if (profile?.academicYear) {
    studentFields.push(`<div class="kv"><span>Academic Year</span><b>${escapeHtml(profile.academicYear)}</b></div>`);
  }
  studentFields.push(`<div class="kv"><span>Report Period</span><b>${escapeHtml(report.reportPeriodLabel)}</b></div>`);

  const courseSubtitle = profile?.department
    ? `<div class="report-sub">${escapeHtml(profile.department)}${profile.academicYear ? ` · ${escapeHtml(profile.academicYear)}` : ''}</div>`
    : profile?.academicYear
      ? `<div class="report-sub">${escapeHtml(profile.academicYear)}</div>`
      : '';

  const attendanceOsLogoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" role="img" aria-label="AttendanceOS"><rect width="48" height="48" rx="12" fill="#0B4F9C"/><rect x="10" y="13" width="28" height="25" rx="5" fill="#ffffff"/><path d="M10 18a5 5 0 0 1 5-5h18a5 5 0 0 1 5 5v3H10z" fill="#3B82F6"/><path d="m17 28 4 4 10-10" fill="none" stroke="#0B4F9C" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><style>
    @page { size: A4 portrait; margin: 12mm 11mm 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #ffffff; color: #162B4D; font: 9pt -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; line-height: 1.38; }
    .top-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 2px solid #D6E4F5; padding-bottom: 10px; margin-bottom: 12px; }
    .brand-box { display: flex; align-items: center; gap: 9px; }
    .brand-box svg { width: 34px; height: 34px; flex: none; }
    .brand-name { font-size: 13.5pt; font-weight: 800; color: #0B3B75; line-height: 1.1; }
    .brand-tag { font-size: 7.5pt; color: #4A6484; }
    .title-center { text-align: center; flex: 1; min-width: 0; }
    .title-center h1 { margin: 0; font-size: 16.5pt; font-weight: 800; color: #0B3B75; letter-spacing: 0.6px; }
    .report-sub { font-size: 8.5pt; color: #365278; font-weight: 600; margin-top: 2px; }
    .gen-chip { border: 1px solid #C5DAF2; background: #F2F7FD; border-radius: 7px; padding: 5px 8px; text-align: right; font-size: 7.5pt; color: #365278; }
    .gen-chip b { display: block; color: #0B3B75; font-size: 8pt; }

    .two-col { display: grid; grid-template-columns: 1.15fr 1fr; gap: 10px; margin-bottom: 11px; }
    .panel { border: 1px solid #C7DCF4; border-radius: 9px; background: #ffffff; overflow: hidden; break-inside: avoid; }
    .panel-hd { background: #0B3B75; color: #ffffff; padding: 6px 11px; font-size: 9.5pt; font-weight: 700; letter-spacing: 0.2px; }
    .panel-hd.warn-hd { background: #D97706; }
    .panel-body { padding: 9px 11px; }

    .kv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; }
    .kv { font-size: 8.2pt; min-width: 0; overflow-wrap: anywhere; }
    .kv span { display: block; color: #5D7491; font-size: 7.3pt; }
    .kv b { color: #0F294D; font-weight: 700; }

    .overall-card { border-radius: 9px; background: #0A3264; color: #ffffff; overflow: hidden; break-inside: avoid; }
    .overall-card .panel-hd { background: #07264D; border-bottom: 1px solid rgba(255,255,255,0.12); }
    .overall-body { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; }
    .gauge-wrap { display: flex; flex-direction: column; align-items: center; gap: 5px; flex: none; }
    .standing-pill { font-size: 7.5pt; font-weight: 700; padding: 2px 8px; border-radius: 999px; }
    .standing-ok { background: #22C55E; color: #ffffff; }
    .standing-bad { background: #EF4444; color: #ffffff; }
    .standing-muted { background: #64748B; color: #ffffff; }
    .legend { flex: 1; font-size: 8pt; }
    .legend-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 3px; }
    .legend-lbl { display: flex; align-items: center; gap: 6px; color: #DCE9FA; }
    .dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; }
    .legend-total { border-top: 1px solid rgba(255,255,255,0.2); margin-top: 5px; padding-top: 4px; display: flex; justify-content: space-between; font-weight: 700; color: #ffffff; }

    .section-block { margin-bottom: 11px; }
    .section-bar { background: #0B3B75; color: #ffffff; padding: 6px 11px; border-radius: 7px 7px 0 0; font-size: 9.5pt; font-weight: 700; break-after: avoid; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7.8pt; background: #ffffff; border: 1px solid #C7DCF4; }
    th { background: #DCEAF9; color: #0B3B75; text-align: left; font-weight: 700; }
    th, td { padding: 5px 5px; border: 1px solid #D8E6F5; vertical-align: middle; overflow-wrap: anywhere; word-break: break-word; }
    th.num, td.num { text-align: center; font-variant-numeric: tabular-nums; }
    .code-cell { font-weight: 700; color: #0B3B75; text-align: center; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    tbody tr:nth-child(even) { background: #F7FAFE; }

    .pct-pill { display: inline-block; padding: 2px 7px; border-radius: 999px; font-weight: 700; font-size: 7.5pt; }
    .pct-ok { background: #DCFCE7; color: #166534; }
    .pct-warn { background: #FEF3C7; color: #92400E; }
    .pct-bad { background: #FEE2E2; color: #991B1B; }
    .pct-muted { background: #F1F5F9; color: #475569; }

    .status-pill { display: inline-block; padding: 2px 6px; border-radius: 999px; font-size: 7pt; font-weight: 700; }
    .st-ok { background: #DCFCE7; color: #166534; }
    .st-bad { background: #FEE2E2; color: #991B1B; }
    .st-muted { background: #EEF2F6; color: #475569; }

    .warn-list, .hc-list { list-style: none; margin: 0; padding: 0; }
    .warn-list li, .hc-list li { display: flex; align-items: flex-start; gap: 6px; font-size: 8pt; margin-bottom: 5px; break-inside: avoid; }
    .warn-dot { width: 15px; height: 15px; border-radius: 50%; color: #ffffff; font-size: 7pt; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; flex: none; margin-top: 1px; }
    .dot-red { background: #DC2626; }
    .dot-amber { background: #D97706; }
    .dot-blue { background: #2563EB; }
    .threshold-note { background: #EEF5FD; border: 1px solid #C7DCF4; border-radius: 6px; padding: 6px 8px; margin-top: 7px; font-size: 7.7pt; color: #0B3B75; font-weight: 600; }
    .hc-tag { display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 7pt; font-weight: 700; flex: none; }
    .hc-hol { background: #FEF3C7; color: #92400E; }
    .hc-can { background: #E2E8F0; color: #334155; }
    .formula-note { font-size: 7.4pt; color: #5D7491; margin: 5px 0 0; }

    footer { margin-top: 14px; border-top: 1.5px solid #D6E4F5; padding-top: 6px; display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 7.2pt; color: #4A6484; break-inside: avoid; }
    .ft-brand { display: flex; align-items: center; gap: 5px; font-weight: 700; color: #0B3B75; }
    .ft-brand svg { width: 14px; height: 14px; }
    .ft-disc { text-align: center; flex: 1; }
    @media screen {
      body { padding: 18px; max-width: 900px; margin: auto; }
    }
  </style></head><body>

  <header class="top-header">
    <div class="brand-box">
      ${attendanceOsLogoSvg}
      <div>
        <div class="brand-name">AttendanceOS</div>
        <div class="brand-tag">Track · Analyze · Excel</div>
      </div>
    </div>
    <div class="title-center">
      <h1>ATTENDANCE REPORT</h1>
      ${courseSubtitle}
    </div>
    <div class="gen-chip">
      Generated On
      <b>${generatedFormatted}</b>
    </div>
  </header>

  <section class="two-col">
    <div class="panel">
      <div class="panel-hd">Student Information</div>
      <div class="panel-body">
        <div class="kv-grid">
          ${studentFields.join('')}
        </div>
      </div>
    </div>

    <div class="overall-card">
      <div class="panel-hd">Overall Attendance</div>
      <div class="overall-body">
        <div class="gauge-wrap">
          <svg width="92" height="92" viewBox="0 0 92 92" aria-label="Overall percentage">
            <circle cx="46" cy="46" r="${ringRadius}" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="8"/>
            <circle cx="46" cy="46" r="${ringRadius}" fill="none" stroke="${ringColor}" stroke-width="8" stroke-linecap="round"
              stroke-dasharray="${ringCircumference.toFixed(2)}" stroke-dashoffset="${ringDashOffset.toFixed(2)}" transform="rotate(-90 46 46)"/>
            <text x="46" y="50" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="800">${metrics.hasEligibleSessions ? `${metrics.percentage.toFixed(2)}%` : '—'}</text>
          </svg>
          <span class="standing-pill ${standingCls}">${standingText}</span>
        </div>
        <div class="legend">
          <div class="legend-row"><span class="legend-lbl"><span class="dot" style="background:#34d399"></span>Present</span><b>${metrics.presentCount}</b></div>
          <div class="legend-row"><span class="legend-lbl"><span class="dot" style="background:#f87171"></span>Absent</span><b>${metrics.absentCount}</b></div>
          <div class="legend-row"><span class="legend-lbl"><span class="dot" style="background:#fbbf24"></span>Cancelled</span><b>${metrics.cancelledCount}</b></div>
          <div class="legend-row"><span class="legend-lbl"><span class="dot" style="background:#94a3b8"></span>Not Marked</span><b>${metrics.pendingCount}</b></div>
          <div class="legend-total"><span>Total Scheduled</span><span>${report.totalScheduledClasses}</span></div>
        </div>
      </div>
    </div>
  </section>

  <section class="section-block">
    <div class="section-bar">Subject-wise Attendance</div>
    <table>
      <colgroup>
        <col style="width:29%"/><col style="width:11%"/><col style="width:10%"/><col style="width:9%"/><col style="width:9%"/><col style="width:10%"/><col style="width:10%"/><col style="width:12%"/>
      </colgroup>
      <thead>
        <tr><th>Subject</th><th class="num">Code</th><th class="num">Conducted</th><th class="num">Present</th><th class="num">Absent</th><th class="num">Cancelled</th><th class="num">Not Marked</th><th class="num">Percentage</th></tr>
      </thead>
      <tbody>${subjectRows || '<tr><td colspan="8">No subjects configured for this semester.</td></tr>'}</tbody>
    </table>
    <p class="formula-note">Attendance formula: Present ÷ (Present + Absent) × 100. Cancelled classes, holidays, and Not Marked classes are excluded from conducted totals.</p>
  </section>

  <section class="two-col">
    <div class="panel">
      <div class="panel-hd">Theory &amp; Practical Breakdown</div>
      <div class="panel-body" style="padding:0;">
        <table style="border:none;">
          <colgroup><col style="width:38%"/><col style="width:31%"/><col style="width:31%"/></colgroup>
          <thead><tr><th>Subject</th><th class="num">Theory</th><th class="num">Practical</th></tr></thead>
          <tbody>${splitRows || '<tr><td colspan="3">No subjects available.</td></tr>'}</tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <div class="panel-hd warn-hd">Attendance Warnings</div>
      <div class="panel-body">
        ${
          warningItemsHtml.length > 0
            ? `<ul class="warn-list">${warningItemsHtml.join('')}</ul>`
            : '<p style="margin:0;font-size:8pt;color:#4A6484;">No threshold warnings or unmarked session notices in current subjects.</p>'
        }
        <div class="threshold-note">Configured threshold: maintain minimum ${metrics.targetPercentage}% attendance.</div>
      </div>
    </div>
  </section>

  <section class="section-block">
    <div class="section-bar">Detailed Attendance History (${report.sessions.length} classes)</div>
    <table>
      <colgroup>
        <col style="width:10%"/><col style="width:7%"/><col style="width:8%"/><col style="width:23%"/><col style="width:8%"/><col style="width:7%"/><col style="width:7%"/><col style="width:9%"/><col style="width:8%"/><col style="width:13%"/>
      </colgroup>
      <thead>
        <tr><th>Date</th><th>Day</th><th>Code</th><th>Subject Name</th><th>Type</th><th>Start</th><th>End</th><th>Room</th><th>Batch</th><th>Status</th></tr>
      </thead>
      <tbody>${historyRows || '<tr><td colspan="10">No attendance history available for this semester.</td></tr>'}</tbody>
    </table>
  </section>

  <section class="two-col">
    <div class="panel">
      <div class="panel-hd">Holidays &amp; Cancelled Classes</div>
      <div class="panel-body">
        ${
          holidayAndCancelItems.length > 0
            ? `<ul class="hc-list">${holidayAndCancelItems.join('')}</ul>`
            : '<p style="margin:0;font-size:8pt;color:#4A6484;">No holidays or cancelled classes recorded.</p>'
        }
      </div>
    </div>

    <div class="panel">
      <div class="panel-hd">Report Summary</div>
      <div class="panel-body">
        <div class="kv-grid">
          <div class="kv"><span>Total Conducted Classes</span><b>${metrics.totalEligibleSessions}</b></div>
          <div class="kv"><span>Total Scheduled Classes</span><b>${report.totalScheduledClasses}</b></div>
          <div class="kv"><span>Theory Summary</span><b>${percentageBadge(report.attendance.theory)}</b></div>
          <div class="kv"><span>Practical Summary</span><b>${report.attendance.practical.hasEligibleSessions ? percentageBadge(report.attendance.practical) : '—'}</b></div>
          <div class="kv" style="grid-column:span 2;"><span>Attendance Period</span><b>${escapeHtml(report.reportPeriodLabel)}</b></div>
        </div>
      </div>
    </div>
  </section>

  <footer>
    <div class="ft-brand">${attendanceOsLogoSvg}<span>AttendanceOS</span></div>
    <div class="ft-disc">This report is generated from user-maintained attendance records and is not an official college attendance certificate.</div>
    <div>${generatedDateShort}</div>
  </footer>
  </body></html>`;
}

export function getReportDayLabel(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC',
  });
}

export function getRecordForSession(
  session: AttendanceReportSession,
  records: readonly AttendanceRecord[],
): AttendanceRecord | undefined {
  if (session.id) return records.find((record) => record.id === session.id);
  return undefined;
}
