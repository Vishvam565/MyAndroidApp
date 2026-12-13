import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo } from "react";
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";

import {
  ActionButton,
  Badge,
  Card,
  Chip,
  EmptyState,
  ProgressBar,
  SectionTitle,
} from "@/components/attend/UiPrimitives";
import { DEFAULT_ATTENDANCE_TARGET } from "@/constants/app";
import { useAppPalette } from "@/constants/palette";
import { useAttendance } from "@/context/AttendanceContext";
import {
  buildEngineSessionsFromSchedule,
  calculateSubjectAttendance,
} from "@/utils/attendanceCalculationEngine";
import { getTodayISODate } from "@/utils/date";

export default function SubjectDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const isWideLayout = width >= 600;
  const p = useAppPalette();
  const router = useRouter();
  const { state, activeSemester, updateSubjectTarget, deleteSubject } =
    useAttendance();

  const subject = state.subjects.find((s) => !s.deletedAt && s.id === id);
  const todayISO = getTodayISODate();
  const defaultTarget =
    state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;

  const breakdown = useMemo(() => {
    if (!subject) return null;
    const sessions = buildEngineSessionsFromSchedule({
      attendanceRecords: state.attendanceRecords,
      slots: state.slots,
      subjects: state.subjects,
      semesters: state.semesters,
      holidays: state.holidays,
      exceptions: state.exceptions,
      anchorDateISO: todayISO,
      lookbackDays: 7,
      semesterStartDate: activeSemester?.startDate,
      filters: {
        division: state.profile?.division,
        batch: state.profile?.batch,
      },
    });

    return calculateSubjectAttendance(sessions, subject.id, {
      subjectCode: subject.code,
      subjectName: subject.name,
      accentColor: subject.color,
      targetPercentage: subject.targetPercentage ?? defaultTarget,
    });
  }, [
    subject,
    state.attendanceRecords,
    state.slots,
    state.subjects,
    state.semesters,
    state.holidays,
    state.exceptions,
    state.profile?.division,
    state.profile?.batch,
    todayISO,
    activeSemester?.startDate,
    defaultTarget,
  ]);

  const subjectRecords = useMemo(
    () =>
      state.attendanceRecords
        .filter((r) => !r.deletedAt && r.subjectId === id)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [state.attendanceRecords, id],
  );

  if (!subject || !breakdown) {
    return (
      <View style={[styles.center, { backgroundColor: p.background }]}>
        <EmptyState
          icon="book-outline"
          title="Subject Not Found"
          message="This subject may have been removed."
          actionTitle="Go Back"
          onAction={() =>
            router.canGoBack() ? router.back() : router.replace("/")
          }
        />
      </View>
    );
  }

  const target = subject.targetPercentage ?? defaultTarget;

  const confirmDelete = () => {
    Alert.alert(
      "Delete Subject",
      `Remove ${subject.name} and all its timetable slots & records?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            deleteSubject(subject.id);
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace("/");
            }
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={styles.container}
    >
      <Card style={{ gap: 12 }}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.code, { color: subject.color }]}>
              {subject.code}
            </Text>
            <Text style={[styles.title, { color: p.text }]}>
              {subject.name}
            </Text>
            {subject.instructor ? (
              <Text style={[styles.subMeta, { color: p.textSecondary }]}>
                {subject.instructor}
              </Text>
            ) : null}
          </View>
          <Text
            style={[
              styles.bigPct,
              {
                color: !breakdown.overall.hasEligibleSessions
                  ? p.text
                  : breakdown.overall.isOnTrack
                    ? p.success
                    : p.danger,
              },
            ]}
          >
            {breakdown.overall.hasEligibleSessions
              ? `${breakdown.overall.percentage.toFixed(1)}%`
              : "--"}
          </Text>
        </View>

        <ProgressBar
          value={breakdown.overall.percentage}
          target={target}
          color={breakdown.overall.isOnTrack ? subject.color : p.danger}
          height={10}
        />

        <View style={styles.badgeRow}>
          <Badge
            label={
              !breakdown.overall.hasEligibleSessions
                ? `Target ${target}%`
                : breakdown.overall.isOnTrack
                  ? `${breakdown.overall.safeBunks} safe bunks`
                  : `Attend ${breakdown.overall.classesNeededToRecover} consecutive classes`
            }
            tone={
              !breakdown.overall.hasEligibleSessions
                ? "neutral"
                : breakdown.overall.isOnTrack
                  ? "success"
                  : "danger"
            }
          />
          <Badge
            label={`${breakdown.overall.presentCount}/${breakdown.overall.totalEligibleSessions} counted`}
            tone="neutral"
          />
        </View>
      </Card>

      {/* Theory vs Practical */}
      <View style={styles.splitRow}>
        <Card style={{ flex: 1, gap: 4 }}>
          <Text style={[styles.splitLabel, { color: p.textSecondary }]}>
            Theory
          </Text>
          <Text style={[styles.splitVal, { color: p.text }]}>
            {breakdown.theory.hasEligibleSessions
              ? `${breakdown.theory.percentage.toFixed(1)}%`
              : "--"}
          </Text>
          <Text style={[styles.subMeta, { color: p.textMuted }]}>
            {breakdown.theory.presentCount}/
            {breakdown.theory.totalEligibleSessions} sessions
          </Text>
        </Card>
        <Card style={{ flex: 1, gap: 4 }}>
          <Text style={[styles.splitLabel, { color: p.textSecondary }]}>
            Practical / Lab
          </Text>
          <Text style={[styles.splitVal, { color: p.text }]}>
            {breakdown.practical.hasEligibleSessions
              ? `${breakdown.practical.percentage.toFixed(1)}%`
              : "--"}
          </Text>
          <Text style={[styles.subMeta, { color: p.textMuted }]}>
            {breakdown.practical.presentCount}/
            {breakdown.practical.totalEligibleSessions} sessions
          </Text>
        </Card>
      </View>

      {/* Subject Target Stepper */}
      <Card style={[styles.targetCard, isWideLayout && styles.targetCardWide]}>
        <View
          style={[styles.targetInfo, isWideLayout && styles.targetInfoWide]}
        >
          <Text style={[styles.targetTitle, { color: p.text }]}>
            Subject Target: {target}%
          </Text>
          <Text style={[styles.subMeta, { color: p.textMuted }]}>
            Customize threshold for this course
          </Text>
        </View>
        <View style={styles.targetActions}>
          <Chip
            label="-5%"
            selected={false}
            onPress={() =>
              updateSubjectTarget(subject.id, Math.max(50, target - 5))
            }
          />
          <Chip
            label="+5%"
            selected={false}
            onPress={() =>
              updateSubjectTarget(subject.id, Math.min(95, target + 5))
            }
          />
        </View>
      </Card>

      <SectionTitle title={`Recent History (${subjectRecords.length})`} />
      {subjectRecords.length === 0 ? (
        <EmptyState
          icon="time-outline"
          title="No Marked Sessions Yet"
          message="Mark classes in Dashboard or Attendance to see history here."
        />
      ) : (
        <View style={{ gap: 8 }}>
          {subjectRecords.slice(0, 20).map((rec) => (
            <Card key={rec.id} style={styles.logRow}>
              <View>
                <Text style={[styles.logDate, { color: p.text }]}>
                  {rec.date}
                </Text>
                <Text style={[styles.subMeta, { color: p.textMuted }]}>
                  {rec.startTime ?? "--"}–{rec.endTime ?? "--"} •{" "}
                  {rec.slotType === "lab" ? "Practical" : "Theory"}
                </Text>
              </View>
              <Badge
                label={rec.status}
                tone={
                  rec.status === "PRESENT"
                    ? "success"
                    : rec.status === "ABSENT"
                      ? "danger"
                      : rec.status === "CANCELLED"
                        ? "warning"
                        : "neutral"
                }
              />
            </Card>
          ))}
        </View>
      )}

      <ActionButton
        title="Delete Subject"
        icon="trash-outline"
        variant="danger"
        onPress={confirmDelete}
        style={{ marginTop: 8 }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", padding: 16 },
  container: { padding: 16, gap: 12, paddingBottom: 36 },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  code: { fontSize: 12, fontWeight: "800" },
  title: { fontSize: 20, fontWeight: "800", marginTop: 2 },
  subMeta: { fontSize: 12, marginTop: 2 },
  bigPct: { fontSize: 28, fontWeight: "800" },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  splitRow: { flexDirection: "row", gap: 10 },
  splitLabel: { fontSize: 12, fontWeight: "600" },
  splitVal: { fontSize: 20, fontWeight: "800" },
  targetCard: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 12,
  },
  targetCardWide: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
  },
  targetInfo: {
    flexShrink: 1,
    minWidth: 0,
  },
  targetInfoWide: {
    flex: 1,
  },
  targetActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    flexShrink: 0,
  },
  targetTitle: { fontSize: 14, fontWeight: "700" },
  logRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
  },
  logDate: { fontSize: 14, fontWeight: "700" },
});
