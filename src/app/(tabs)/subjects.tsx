import { useRouter } from 'expo-router';
import React, { useCallback, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useFloatingTabBarClearance } from '@/components/FloatingTabBar';
import {
  Card,
  EmptyState,
  ProgressBar,
  SectionTitle,
} from '@/components/attend/UiPrimitives';
import { useAppPalette } from '@/constants/palette';
import { useAttendanceData } from '@/context/AttendanceContext';
import type { SubjectAttendanceBreakdown } from '@/utils/attendanceCalculationEngine';

export default function SubjectsBreakdownScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const { activeSemester, overallReport } = useAttendanceData();
  const tabBarClearance = useFloatingTabBarClearance();

  const handlePressSubjectId = useCallback(
    (subjectId: string) => {
      router.push({
        pathname: '/subject/[id]',
        params: { id: subjectId },
      });
    },
    [router],
  );

  const sortedSubjects = useMemo(
    () =>
      [...overallReport.subjects].sort(
        (a, b) =>
          (a.subjectCode || a.subjectName).localeCompare(b.subjectCode || b.subjectName) ||
          a.subjectName.localeCompare(b.subjectName),
      ),
    [overallReport.subjects],
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={[styles.container, { paddingBottom: tabBarClearance }]}
    >
      <SectionTitle title="Subject Breakdown" />
      <Text style={[styles.breakdownSub, { color: p.textSecondary }]}>
        {activeSemester?.name ? `${activeSemester.name} · ` : ''}
        Theory &amp; Practical breakdown (Cancelled and Not Marked excluded)
      </Text>
      {sortedSubjects.length === 0 ? (
        <EmptyState
          icon="bar-chart-outline"
          title="No subjects configured"
          message="Add classes in Timetable to track subject-wise theory and practical attendance."
          actionTitle="Open Timetable"
          onAction={() => router.push('/(tabs)/timetable')}
        />
      ) : (
        <View style={{ gap: 10 }}>
          {sortedSubjects.map((subject) => (
            <SubjectBreakdownCard
              key={subject.subjectId}
              subject={subject}
              onPressSubject={handlePressSubjectId}
            />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const SubjectBreakdownCard = React.memo(function SubjectBreakdownCard({
  subject,
  onPressSubject,
}: {
  subject: SubjectAttendanceBreakdown;
  onPressSubject: (subjectId: string) => void;
}) {
  const p = useAppPalette();
  const statusColor = subject.overall.hasEligibleSessions
    ? subject.overall.isOnTrack
      ? p.success
      : p.danger
    : p.textMuted;

  return (
    <Pressable onPress={() => onPressSubject(subject.subjectId)}>
      <Card style={{ gap: 10 }}>
        <View style={styles.subjectTop}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.subjectCode, { color: p.primary }]}>
              {subject.subjectCode || 'SUBJECT'}
            </Text>
            <Text style={[styles.subjectName, { color: p.text }]} numberOfLines={2}>
              {subject.subjectName}
            </Text>
          </View>
          <Text style={[styles.subjectPercent, { color: statusColor }]}>
            {subject.overall.hasEligibleSessions
              ? `${subject.overall.percentage.toFixed(1)}%`
              : '—'}
          </Text>
        </View>

        <ProgressBar
          value={subject.overall.percentage}
          target={subject.targetPercentage}
          color={subject.overall.isOnTrack ? subject.accentColor : p.danger}
        />

        <View style={styles.splitMetricsRow}>
          <View style={[styles.splitMetricBox, { backgroundColor: p.cardMuted }]}>
            <Text style={[styles.splitMetricLabel, { color: p.textMuted }]}>Theory</Text>
            <Text style={[styles.splitMetricVal, { color: p.text }]}>
              {subject.theory.hasEligibleSessions
                ? `${subject.theory.presentCount}/${subject.theory.totalEligibleSessions} · ${subject.theory.percentage.toFixed(1)}%`
                : '—'}
            </Text>
          </View>
          <View style={[styles.splitMetricBox, { backgroundColor: p.cardMuted }]}>
            <Text style={[styles.splitMetricLabel, { color: p.textMuted }]}>Practical / Lab</Text>
            <Text style={[styles.splitMetricVal, { color: p.text }]}>
              {subject.practical.hasEligibleSessions
                ? `${subject.practical.presentCount}/${subject.practical.totalEligibleSessions} · ${subject.practical.percentage.toFixed(1)}%`
                : '—'}
            </Text>
          </View>
        </View>

        <Text style={[styles.breakdownSub, { color: p.textSecondary }]}>
          {subject.overall.presentCount}/{subject.overall.totalEligibleSessions} attended · Target{' '}
          {subject.targetPercentage}%
          {subject.overall.pendingCount > 0 ? ` · ${subject.overall.pendingCount} Unmarked` : ''}
          {subject.overall.cancelledCount > 0
            ? ` · ${subject.overall.cancelledCount} Cancelled`
            : ''}
        </Text>
      </Card>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  breakdownSub: { fontSize: 11, lineHeight: 16 },
  subjectTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  subjectCode: { fontSize: 11, fontWeight: '800' },
  subjectName: { fontSize: 15, fontWeight: '700' },
  subjectPercent: { fontSize: 18, fontWeight: '800' },
  splitMetricsRow: { flexDirection: 'row', gap: 8 },
  splitMetricBox: { flex: 1, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, gap: 2 },
  splitMetricLabel: { fontSize: 10, fontWeight: '600' },
  splitMetricVal: { fontSize: 12, fontWeight: '800' },
});
