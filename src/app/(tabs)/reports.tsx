import { useRouter } from 'expo-router';
import React, { useCallback } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  AttendancePdfPreviewModal,
  useAttendancePdfExport,
} from '@/components/attend/AttendancePdfExportModal';
import {
  ActionButton,
  Badge,
  Card,
  EmptyState,
  ProgressBar,
  SectionTitle,
} from '@/components/attend/UiPrimitives';
import { DEFAULT_ATTENDANCE_TARGET } from '@/constants/app';
import { useAppPalette } from '@/constants/palette';
import { useAttendance } from '@/context/AttendanceContext';
import type { SubjectAttendanceBreakdown } from '@/utils/attendanceCalculationEngine';

export default function ReportsScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const {
    state,
    activeSemester,
    isHydrated,
    storageError,
    syncStatus,
  } = useAttendance();

  const pdfExport = useAttendancePdfExport({ state, activeSemester });
  const { report } = pdfExport;
  const overall = report.attendance.overall;
  const target = state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;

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
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: p.background }}
        contentContainerStyle={styles.container}
      >
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.screenTitle, { color: p.text }]}>Attendance Reports</Text>
            <Text style={[styles.subtitle, { color: p.textSecondary }]}>
              Generated from this profile’s saved attendance records
              {syncStatus.userId ? ` · ${syncStatus.userEmail ?? 'Cloud account'}` : ' · available offline'}
            </Text>
          </View>
          <Badge
            label={report.sessions.length ? `${report.sessions.length} classes` : 'No classes'}
            tone={report.sessions.length ? 'primary' : 'neutral'}
          />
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
              tone={overall.isOnTrack ? 'success' : 'danger'}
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
          {overall.hasEligibleSessions && !overall.isOnTrack ? (
            <Text style={[styles.warning, { color: p.danger }]}>
              Low attendance: below your {overall.targetPercentage}% target.
            </Text>
          ) : null}
        </Card>

        <View style={styles.reportActionRow}>
          <View style={{ flex: 1 }}>
            <ActionButton
              title={pdfExport.isGenerating ? 'Generating…' : 'Preview PDF'}
              icon="document-text-outline"
              variant="secondary"
              disabled={pdfExport.isGenerating || pdfExport.isSharing || !state.profile}
              onPress={() => void pdfExport.generatePdf()}
            />
          </View>
          <View style={{ flex: 1 }}>
            <ActionButton
              title={pdfExport.isSharing ? 'Preparing…' : 'Share PDF'}
              icon="share-outline"
              variant="primary"
              disabled={pdfExport.isGenerating || pdfExport.isSharing || !state.profile}
              onPress={() => void pdfExport.sharePdf(true)}
            />
          </View>
        </View>
        {pdfExport.message ? (
          <Text accessibilityLiveRegion="polite" style={[styles.message, { color: p.textSecondary }]}>
            {pdfExport.message}
          </Text>
        ) : null}

        <SectionTitle title="Subject breakdown" />
        {report.attendance.subjects.length === 0 ? (
          <EmptyState
            icon="bar-chart-outline"
            title="No attendance recorded"
            message="Record attendance to build a report."
          />
        ) : (
          report.attendance.subjects.map((subject) => (
            <ReportSubjectCard
              key={subject.subjectId}
              subject={subject}
              onPressSubject={handleOpenSubject}
            />
          ))
        )}
      </ScrollView>

      <AttendancePdfPreviewModal
        visible={pdfExport.isPreviewOpen}
        onClose={() => pdfExport.setIsPreviewOpen(false)}
        generatedPdf={pdfExport.generatedPdf}
        studentName={state.profile?.studentName}
        selectedSemesterLabel={pdfExport.selectedSemesterLabel}
        report={report}
        isGenerating={pdfExport.isGenerating}
        isSharing={pdfExport.isSharing}
        message={pdfExport.message}
        onPreviewPdf={() => void pdfExport.previewPdf()}
        onSavePdf={() => void pdfExport.savePdf()}
        onSharePdf={() => void pdfExport.sharePdf(false)}
        onRegeneratePdf={() => void pdfExport.generatePdf()}
      />
    </>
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
          {subject.overall.absentCount}A · Target {subject.targetPercentage}%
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
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  screenTitle: { fontSize: 23, fontWeight: '800' },
  subtitle: { fontSize: 12, lineHeight: 18, marginTop: 3 },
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
  message: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
  reportActionRow: { flexDirection: 'row', gap: 8 },
});
