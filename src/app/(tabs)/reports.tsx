import { useRouter } from 'expo-router';
import React, { useCallback, useMemo } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  Badge,
  Card,
  EmptyState,
  ProgressBar,
  SectionTitle,
} from '@/components/attend/UiPrimitives';
import { DEFAULT_ATTENDANCE_TARGET } from '@/constants/app';
import { useAppPalette } from '@/constants/palette';
import { useAttendanceData } from '@/context/AttendanceContext';
import {
  buildAttendanceReport,
  DEFAULT_REPORT_FILTERS,
} from '@/services/attendanceReportPdf';
import type { SubjectAttendanceBreakdown } from '@/utils/attendanceCalculationEngine';

export default function ReportsScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const {
    state,
    activeSemester,
    todayISO,
    isHydrated,
    storageError,
  } = useAttendanceData();
  const report = useMemo(
    () =>
      buildAttendanceReport(
        state,
        {
          ...DEFAULT_REPORT_FILTERS,
          semesterId: activeSemester?.id ?? 'ALL',
        },
        { todayISO },
      ),
    [activeSemester?.id, state, todayISO],
  );

  const overall = report.attendance.overall;
  const target = state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;
  const sortedSubjects = useMemo(
    () =>
      [...report.attendance.subjects].sort(
        (a, b) =>
          (a.subjectCode || a.subjectName).localeCompare(b.subjectCode || b.subjectName) ||
          a.subjectName.localeCompare(b.subjectName),
      ),
    [report.attendance.subjects],
  );

  const handleOpenSubject = useCallback(
    (subjectId: string) =>
      router.push({ pathname: '/subject/[id]', params: { id: subjectId } }),
    [router],
  );

  if (!isHydrated) {
    return (
      <View style={[styles.center, { backgroundColor: p.background }]}>
        <Text style={{ color: p.textSecondary }}>Loading saved attendance…</Text>
      </View>
    );
  }

  if (storageError) {
    return (
      <View style={[styles.center, { backgroundColor: p.background }]}>
        <Text style={{ color: p.danger }}>Could not load attendance: {storageError}</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={styles.container}
    >
      <View style={{ gap: 3 }}>
        <Text style={[styles.screenTitle, { color: p.text }]}>Attendance Reports</Text>
        <Text style={[styles.caption, { color: p.textSecondary }]}>
          {activeSemester?.name ?? 'All Semesters'} · {report.reportPeriodLabel}
        </Text>
      </View>

      <Card style={{ gap: 12 }}>
        <View style={styles.summaryTop}>
          <View>
            <Text style={[styles.label, { color: p.textSecondary }]}>Overall attendance</Text>
            <Text
              style={[
                styles.bigPercent,
                {
                  color: !overall.hasEligibleSessions
                    ? p.text
                    : overall.isOnTrack
                      ? p.success
                      : p.danger,
                },
              ]}
            >
              {overall.hasEligibleSessions ? `${overall.percentage.toFixed(1)}%` : '—'}
            </Text>
          </View>
          <Badge
            label={`${overall.presentCount}/${overall.totalEligibleSessions} present`}
            tone={
              !overall.hasEligibleSessions
                ? 'neutral'
                : overall.isOnTrack
                  ? 'success'
                  : 'danger'
            }
          />
        </View>
        <ProgressBar value={overall.percentage} target={target} height={10} />
        <Text style={[styles.caption, { color: p.textSecondary }]}>
          Attendance = Present ÷ (Present + Absent). Cancelled and Not Marked classes do not count
          toward the percentage.
        </Text>
        <View style={styles.miniGrid}>
          <MiniStat title="Present" count={overall.presentCount} />
          <MiniStat title="Absent" count={overall.absentCount} />
          <MiniStat title="Cancelled" count={overall.cancelledCount} />
          <MiniStat title="Not Marked" count={overall.pendingCount} />
        </View>
        <View style={styles.categoryRow}>
          <MiniStat
            title="Theory"
            pct={report.attendance.theory.percentage}
            total={report.attendance.theory.totalEligibleSessions}
          />
          <MiniStat
            title="Practical"
            pct={report.attendance.practical.percentage}
            total={report.attendance.practical.totalEligibleSessions}
          />
        </View>
        {overall.hasEligibleSessions ? (
          overall.isOnTrack ? (
            <Text style={[styles.caption, { color: p.success, fontWeight: '700' }]}>
              On track ({overall.safeBunks} safe bunk{overall.safeBunks === 1 ? '' : 's'} left above{' '}
              {overall.targetPercentage}%).
            </Text>
          ) : (
            <Text style={[styles.warning, { color: p.danger }]}>
              Low attendance: attend {overall.classesNeededToRecover} more class
              {overall.classesNeededToRecover === 1 ? '' : 'es'} to reach {overall.targetPercentage}%.
            </Text>
          )
        ) : overall.pendingCount > 0 ? (
          <Text style={[styles.caption, { color: p.textMuted }]}>
            Unmarked sessions stay excluded until marked Present or Absent on the Attendance tab.
          </Text>
        ) : null}
      </Card>

      <SectionTitle title="Subject breakdown" />
      {sortedSubjects.length === 0 ? (
        <EmptyState
          icon="bar-chart-outline"
          title="No attendance recorded"
          message="Record attendance to build a report."
        />
      ) : (
        sortedSubjects.map((subject) => (
          <ReportSubjectCard
            key={subject.subjectId}
            subject={subject}
            onPressSubject={handleOpenSubject}
          />
        ))
      )}
    </ScrollView>
  );
}

const ReportSubjectCard = React.memo(function ReportSubjectCard({
  subject,
  onPressSubject,
}: {
  subject: SubjectAttendanceBreakdown;
  onPressSubject: (subjectId: string) => void;
}) {
  const p = useAppPalette();
  return (
    <Pressable onPress={() => onPressSubject(subject.subjectId)}>
      <Card style={{ gap: 9 }}>
        <View style={styles.summaryTop}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.subjectCode, { color: p.primary }]}>{subject.subjectCode}</Text>
            <Text style={[styles.subjectName, { color: p.text }]}>{subject.subjectName}</Text>
          </View>
          <Text
            style={[
              styles.subjectPercent,
              {
                color: subject.overall.hasEligibleSessions
                  ? subject.overall.isOnTrack
                    ? p.success
                    : p.danger
                  : p.textMuted,
              },
            ]}
          >
            {subject.overall.hasEligibleSessions ? `${subject.overall.percentage.toFixed(1)}%` : '—'}
          </Text>
        </View>
        <ProgressBar
          value={subject.overall.percentage}
          target={subject.targetPercentage}
          color={subject.overall.isOnTrack ? subject.accentColor : p.danger}
        />
        <Text style={[styles.caption, { color: p.textSecondary }]}>
          Theory {subject.theory.totalEligibleSessions} · Practical{' '}
          {subject.practical.totalEligibleSessions} · {subject.overall.presentCount}P /{' '}
          {subject.overall.absentCount}A
          {subject.overall.pendingCount > 0 ? ` · ${subject.overall.pendingCount} Unmarked` : ''}
          {subject.overall.cancelledCount > 0
            ? ` · ${subject.overall.cancelledCount} Cancelled`
            : ''}{' '}
          · Target {subject.targetPercentage}%
        </Text>
      </Card>
    </Pressable>
  );
});

function MiniStat({
  title,
  pct,
  total,
  count,
}: {
  title: string;
  pct?: number;
  total?: number;
  count?: number;
}) {
  const p = useAppPalette();
  const value = count !== undefined ? String(count) : total ? `${pct?.toFixed(1)}%` : '—';
  return (
    <View style={[styles.miniStat, { backgroundColor: p.cardMuted }]}>
      <Text style={[styles.miniVal, { color: p.text }]}>{value}</Text>
      <Text style={[styles.miniLabel, { color: p.textMuted }]}>
        {title}
        {total !== undefined ? ` · ${total}` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 13, paddingBottom: 112 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  screenTitle: { fontSize: 23, fontWeight: '800' },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  label: { fontSize: 13, fontWeight: '600' },
  bigPercent: { fontSize: 32, fontWeight: '800', marginTop: 2 },
  caption: { fontSize: 11, lineHeight: 17 },
  warning: { fontSize: 12, fontWeight: '800' },
  miniGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  categoryRow: { flexDirection: 'row', gap: 8 },
  miniStat: { flex: 1, minWidth: '20%', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 5, alignItems: 'center' },
  miniVal: { fontSize: 14, fontWeight: '800' },
  miniLabel: { fontSize: 10, fontWeight: '600', marginTop: 3, textAlign: 'center' },
  subjectCode: { fontSize: 11, fontWeight: '800' },
  subjectName: { fontSize: 14, fontWeight: '700' },
  subjectPercent: { fontSize: 17, fontWeight: '800' },
});
