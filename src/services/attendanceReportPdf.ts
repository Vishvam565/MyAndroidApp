import type {
  AttendanceRecord,
  AttendanceStatus,
  AppPersistedState,
  Semester,
  StudentProfile,
} from '@/types/domain';
import {
  buildEngineSessionsFromSchedule,
  calculateOverallAttendanceReport,
  type AttendanceEngineSession,
  type SessionCategoryFilter,
} from '@/utils/attendanceCalculationEngine';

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
  notes?: string;
}

export interface AttendanceReportData {
  filters: AttendanceReportFilters;
  generatedAtISO: string;
  student: StudentProfile | null;
  semesterLabels: string[];
  attendance: ReturnType<typeof calculateOverallAttendanceReport>;
  sessions: AttendanceReportSession[];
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
  const semesters = state.semesters.filter((semester) => {
    if (filters.semesterId !== 'ALL' && semester.id !== filters.semesterId) return false;
    return filters.academicYear === 'ALL'
      || academicYearForSemester(semester, state.profile, state.semesters.find((s) => s.isActive)?.id)
        === filters.academicYear;
  });
  const semesterIds = new Set(semesters.map((semester) => semester.id));
  const subjects = state.subjects.filter(
    (subject) => semesterIds.has(subject.semesterId) && !subject.deletedAt,
  );
  const subjectIds = new Set(subjects.map((subject) => subject.id));
  const slots = state.slots.filter(
    (slot) => semesterIds.has(slot.semesterId) && !slot.deletedAt && slot.isVerified !== false,
  );
  const slotsById = new Map(slots.map((slot) => [slot.id, slot]));
  const records = state.attendanceRecords.filter(
    (record) => semesterIds.has(record.semesterId)
      && subjectIds.has(record.subjectId)
      && !record.deletedAt,
  );
  const recordsById = new Map(records.map((record) => [record.id, record]));

  const sessionSets = semesters.map((semester) => {
    const semesterSlots = slots.filter((slot) => slot.semesterId === semester.id);
    const semesterSubjects = subjects.filter((subject) => subject.semesterId === semester.id);
    const semesterRecords = records.filter((record) => record.semesterId === semester.id);
    const lookback = filters.startDate
      ? Math.min(366, Math.max(0, Math.ceil(
          (new Date(`${options.todayISO}T00:00:00Z`).getTime()
            - new Date(`${filters.startDate}T00:00:00Z`).getTime()) / 86400000,
        )))
      : 90;
    const generated = buildEngineSessionsFromSchedule({
      attendanceRecords: semesterRecords,
      slots: semesterSlots,
      subjects: semesterSubjects,
      semesters: [semester],
      holidays: state.holidays.filter((holiday) => holiday.semesterId === semester.id),
      exceptions: state.exceptions.filter((exception) => exception.semesterId === semester.id),
      anchorDateISO: options.todayISO,
      lookbackDays: lookback,
      semesterStartDate: semester.startDate,
      filters: { division: state.profile?.division, batch: state.profile?.batch },
    });
    const semesterName = semester.name;
    return generated.map((session) => {
      const record = session.id ? recordsById.get(session.id) : undefined;
      const pendingSlotId = session.id?.startsWith('pending__')
        ? session.id.split('__').slice(2).join('__')
        : undefined;
      const slot = record
        ? slotsById.get(record.slotId)
        : pendingSlotId
          ? slotsById.get(pendingSlotId)
          : undefined;
      return {
        ...session,
        semesterName,
        dayLabel: new Date(`${session.date}T00:00:00Z`).toLocaleDateString('en-US', {
          weekday: 'long',
          timeZone: 'UTC',
        }),
        startTime: record?.startTime ?? slot?.startTime,
        endTime: record?.endTime ?? slot?.endTime,
        notes: record?.notes,
      };
    });
  });

  const dateRangeIsValid = !filters.startDate || !filters.endDate || filters.startDate <= filters.endDate;
  let sessions = dateRangeIsValid ? sessionSets.flat() : [];
  if (filters.startDate) sessions = sessions.filter((session) => session.date >= filters.startDate);
  if (filters.endDate) sessions = sessions.filter((session) => session.date <= filters.endDate);
  if (filters.status !== 'ALL') sessions = sessions.filter((session) => session.status === filters.status);

  const subjectsInSelection = filters.subjectId === 'ALL'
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

  const semesterNameById = new Map(semesters.map((semester) => [semester.id, semester.name]));
  const enrichedSessions: AttendanceReportSession[] = sessions
    .filter((session) => filters.subjectId === 'ALL' || session.subjectId === filters.subjectId)
    .filter((session) => filters.category === 'ALL'
      || (filters.category === 'PRACTICAL' ? session.slotType === 'lab' : session.slotType !== 'lab'))
    .map((session) => ({
      ...session,
      semesterName: semesterNameById.get(
        recordsById.get(session.id ?? '')?.semesterId
          ?? slots.find((slot) => slot.id === session.id)?.semesterId
          ?? '',
      ) ?? session.semesterName,
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.startTime ?? '').localeCompare(a.startTime ?? ''));

  return {
    filters,
    generatedAtISO: (options.generatedAt ?? new Date()).toISOString(),
    student: state.profile,
    semesterLabels: semesters.map((semester) => semester.name),
    attendance,
    sessions: enrichedSessions,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

function metricCell(value: number): string {
  return `<td>${value}</td>`;
}

function percentageLabel(metrics: { hasEligibleSessions: boolean; percentage: number }): string {
  return metrics.hasEligibleSessions ? `${metrics.percentage.toFixed(1)}%` : 'No data';
}

export function buildAttendanceReportHtml(report: AttendanceReportData): string {
  const profile = report.student;
  const metrics = report.attendance.overall;
  const subjects = report.attendance.subjects.map((subject) => {
    const all = subject.overall;
    const tone = !all.hasEligibleSessions ? 'No data' : all.isOnTrack ? 'On track' : 'Below target';
    return `<tr>
      <td>${escapeHtml(subject.subjectCode)}</td><td>${escapeHtml(subject.subjectName)}</td>
      ${metricCell(subject.theory.totalEligibleSessions)}${metricCell(subject.practical.totalEligibleSessions)}
      ${metricCell(all.totalEligibleSessions)}${metricCell(all.presentCount)}${metricCell(all.absentCount)}
      <td>${percentageLabel(all)}</td><td>${subject.targetPercentage}%</td><td>${tone}</td></tr>`;
  }).join('');
  const rows = report.sessions.map((session) => `<tr>
    <td>${escapeHtml(session.date)}</td><td>${escapeHtml(session.dayLabel)}</td>
    <td>${escapeHtml(session.subjectCode)} · ${escapeHtml(session.subjectName)}</td>
    <td>${escapeHtml(session.startTime && session.endTime ? `${session.startTime}–${session.endTime}` : '—')}</td>
    <td>${session.slotType === 'lab' ? 'Practical' : 'Theory'}</td>
    <td>${escapeHtml(session.status === 'NOT_MARKED' ? 'Not Marked' : session.status)}</td>
    <td>${escapeHtml(session.notes || '—')}</td></tr>`).join('');
  const period = `${report.filters.startDate || 'All dates'}${report.filters.endDate ? ` to ${report.filters.endDate}` : ''}`;
  const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" role="img" aria-label="AttendanceOS"><rect width="48" height="48" rx="14" fill="#285900"/><rect x="11" y="12" width="26" height="27" rx="6" fill="#fff"/><path d="M11 18a6 6 0 0 1 6-6h14a6 6 0 0 1 6 6v4H11z" fill="#91dc3c"/><path d="m18 29 4 4 9-10" fill="none" stroke="#285900" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><style>
    @page { size: A4; margin: 14mm 12mm 18mm; }
    * { box-sizing: border-box; } body { margin:0; color:#172033; font: 10pt Arial, sans-serif; }
    header { display:flex; align-items:center; gap:10px; border-bottom:3px solid #285900; padding:0 0 12px; margin-bottom:16px; }
    header svg { width:38px;height:38px;flex:none; }
    header img { width:38px;height:38px; } h1 { margin:0;color:#285900;font-size:20pt; } .muted { color:#657083; }
    h2 { margin:20px 0 8px; font-size:14pt; color:#19351a; } h3 { margin:0 0 6px;font-size:10pt; }
    .grid { display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 0; }
    .card { border:1px solid #dbe4d7;border-radius:8px;padding:10px;background:#f8fbf6;break-inside:avoid; }
    .kpi { color:#285900;font-size:20pt;font-weight:700; } .kpi-label {color:#657083;font-size:8pt;}
    .meta { display:grid;grid-template-columns:1fr 1fr;gap:7px 14px; }
    .meta > div { min-width:0;overflow-wrap:anywhere; }
    table { width:100%;border-collapse:collapse;table-layout:fixed;font-size:8pt; }
    th { background:#285900;color:white;text-align:left; } th,td { padding:6px 5px;border:1px solid #dbe4d7;vertical-align:top;overflow-wrap:anywhere; }
    thead { display:table-header-group; } tr { break-inside:avoid; } tbody tr:nth-child(even) { background:#f5f8f3; }
    .page { break-before:page; } .note {font-size:8pt;color:#657083;}
    @page { @bottom-right { content:"Page " counter(page) " of " counter(pages); font:8pt Arial,sans-serif;color:#657083; } }
    footer { position:fixed;bottom:-12mm;left:0;right:0;border-top:1px solid #dbe4d7;padding-top:5px;font-size:8pt;color:#657083; }
    footer::after { content:"Page " counter(page);float:right; }
    @media screen { body { padding:20px;max-width:850px;margin:auto; } .page { margin-top:40px;border-top:2px dashed #ccc;padding-top:20px; } footer { position:static;margin-top:24px; } }
  </style></head><body>
  <header>${logo}<div><h1>AttendanceOS</h1><div class="muted">Personal Attendance Report · Generated ${escapeHtml(new Date(report.generatedAtISO).toLocaleString())}</div></div></header>
  <section><h2>Attendance Summary</h2><div class="meta card">
    <div><b>Student</b><br/>${escapeHtml(profile?.studentName || 'Student')}</div>
    <div><b>College / Department</b><br/>${escapeHtml(profile?.collegeName || '—')} · ${escapeHtml(profile?.department || '—')}</div>
    <div><b>Academic year / semester</b><br/>${escapeHtml(report.filters.academicYear === 'ALL' ? (profile?.academicYear || 'All years') : report.filters.academicYear)} · ${escapeHtml(report.semesterLabels.join(', ') || 'No semester selected')}</div>
    <div><b>Division / batch</b><br/>${escapeHtml(profile?.division || '—')} / ${escapeHtml(profile?.batch || '—')}</div>
    <div><b>Selected period</b><br/>${escapeHtml(period)}</div>
    <div><b>Class type / status</b><br/>${escapeHtml(report.filters.category)} / ${escapeHtml(report.filters.status)}</div>
  </div><div class="grid">
    <div class="card"><div class="kpi">${metrics.hasEligibleSessions ? `${metrics.percentage.toFixed(1)}%` : '—'}</div><div class="kpi-label">Overall attendance</div></div>
    <div class="card"><div class="kpi">${metrics.presentCount}/${metrics.totalEligibleSessions}</div><div class="kpi-label">Present / eligible classes</div></div>
    <div class="card"><div class="kpi">${metrics.isOnTrack ? 'On track' : 'Below target'}</div><div class="kpi-label">Target ${metrics.targetPercentage}%</div></div>
    <div class="card"><h3>Present</h3>${metrics.presentCount}</div><div class="card"><h3>Absent</h3>${metrics.absentCount}</div>
    <div class="card"><h3>Cancelled / Not marked</h3>${metrics.cancelledCount} / ${metrics.pendingCount}</div>
  </div><p class="note">Attendance percentage = Present ÷ (Present + Absent) × 100. Cancelled and Not Marked classes are excluded from the denominator. A practical session is counted once per attendance record.</p>
  <div class="grid"><div class="card"><h3>Theory</h3>${percentageLabel(report.attendance.theory)} · ${report.attendance.theory.presentCount}/${report.attendance.theory.totalEligibleSessions}</div><div class="card"><h3>Practical</h3>${percentageLabel(report.attendance.practical)} · ${report.attendance.practical.presentCount}/${report.attendance.practical.totalEligibleSessions}</div></div></section>
  <section class="page"><h2>Subject-wise Attendance</h2><table><thead><tr><th>Code</th><th>Subject</th><th>Theory</th><th>Practical</th><th>Total</th><th>Present</th><th>Absent</th><th>Attendance</th><th>Target</th><th>Status</th></tr></thead><tbody>${subjects || '<tr><td colspan="10">No subjects match these filters.</td></tr>'}</tbody></table></section>
  <section class="page"><h2>Detailed Attendance History</h2><table><thead><tr><th>Date</th><th>Day</th><th>Subject</th><th>Class time</th><th>Type</th><th>Status</th><th>Notes</th></tr></thead><tbody>${rows || '<tr><td colspan="7">No attendance records match these filters.</td></tr>'}</tbody></table></section>
  <footer>AttendanceOS · Personal report, not an official transcript · Generated ${escapeHtml(report.generatedAtISO.slice(0, 10))}</footer>
  </body></html>`;
}

export function getReportDayLabel(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long', timeZone: 'UTC',
  });
}

export function getRecordForSession(
  session: AttendanceReportSession,
  records: readonly AttendanceRecord[],
): AttendanceRecord | undefined {
  if (session.id) return records.find((record) => record.id === session.id);
  return undefined;
}
