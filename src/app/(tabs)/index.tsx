import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import React, { useCallback, useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ClassAttendanceCard } from "@/components/attend/ClassAttendanceCard";
import {
  Badge,
  Card,
  EmptyState,
  ProgressBar,
  SectionTitle,
} from "@/components/attend/UiPrimitives";
import { DEFAULT_ATTENDANCE_TARGET } from "@/constants/app";
import { useAppPalette } from "@/constants/palette";
import { useAttendance } from "@/context/AttendanceContext";
import type { AttendanceStatus } from "@/types/domain";
import {
  formatDisplayDate,
  formatDurationMinutes,
  getTodayISODate,
  parseISODateLocal,
} from "@/utils/date";
import { buildDailySchedule, type DailyClassItem } from "@/utils/scheduleEngine";

export default function DashboardScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const {
    state,
    activeSemester,
    overallReport,
    warnings,
    syncStatus,
    conflicts,
    markAttendance,
    syncNow,
  } = useAttendance();

  const todayISO = getTodayISODate();
  const target =
    state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;

  const todaySchedule = useMemo(() => {
    const currentNow = new Date();
    return buildDailySchedule({
      targetDate: parseISODateLocal(todayISO),
      todayDate: currentNow,
      slots: state.slots,
      semesters: state.semesters,
      subjects: state.subjects,
      holidays: state.holidays,
      exceptions: state.exceptions,
      attendanceRecords: state.attendanceRecords,
      filters: {
        division: state.profile?.division,
        batch: state.profile?.batch,
      },
    });
  }, [
    todayISO,
    state.slots,
    state.semesters,
    state.subjects,
    state.holidays,
    state.exceptions,
    state.attendanceRecords,
    state.profile?.division,
    state.profile?.batch,
  ]);

  const recordStatusMap = useMemo(() => {
    const map = new Map<string, AttendanceStatus>();
    for (const rec of state.attendanceRecords) {
      if (rec.date === todayISO) {
        map.set(rec.slotId, rec.status);
      }
    }
    return map;
  }, [state.attendanceRecords, todayISO]);

  const handlePressSubjectId = useCallback(
    (subjectId: string) => {
      router.push({ pathname: "/subject/[id]", params: { id: subjectId } });
    },
    [router],
  );

  const handleMarkClass = useCallback(
    (item: DailyClassItem, status: AttendanceStatus) =>
      markAttendance({
        dateISO: todayISO,
        slotId: item.slotId ?? item.id,
        subjectId: item.subjectId,
        status,
        slotType: item.slotType,
        startTime: item.startTime,
        endTime: item.endTime,
        subjectCode: item.subjectCode,
        subjectName: item.subjectName,
      }),
    [markAttendance, todayISO],
  );

  const { overall, theory, practical } = overallReport;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={styles.container}
    >
      <View style={styles.greetingRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.greetingSub, { color: p.textSecondary }]}>
            {todaySchedule.dayLabel}, {todaySchedule.displayDate}
          </Text>
          <Text style={[styles.greetingTitle, { color: p.text }]}>
            {state.profile?.studentName
              ? `Hi, ${state.profile.studentName}`
              : "AttendanceOS"}
          </Text>
        </View>
        <Pressable
          onPress={() => router.push("/timetable-import")}
          style={[styles.parsePill, { backgroundColor: p.primarySoft }]}
        >
          <Ionicons name="calendar-outline" size={16} color={p.primary} />
          <Text style={[styles.parsePillText, { color: p.primary }]}>
            Import
          </Text>
        </Pressable>
      </View>

      {syncStatus.status === "offline" ? (
        <Badge label="Offline · Showing saved data" tone="neutral" />
      ) : null}

      {syncStatus.status === "error" ? (
        <Pressable onPress={() => void syncNow()}>
          <Card style={{ gap: 5, borderColor: p.warning }}>
            <Text style={{ color: p.text, fontSize: 13, fontWeight: "800" }}>
              Cloud sync is pending
            </Text>
            <Text style={{ color: p.textSecondary, fontSize: 12, lineHeight: 18 }}>
              Showing this account’s saved data. Tap to retry synchronization.
            </Text>
          </Card>
        </Pressable>
      ) : null}

      {conflicts.length > 0 ? (
        <Pressable onPress={() => router.push("/(tabs)/profile?section=conflicts")}>
          <Card
            style={{
              borderColor: p.danger,
              backgroundColor: p.dangerSoft,
              gap: 4,
            }}
          >
            <Text style={{ color: p.danger, fontSize: 13, fontWeight: "800" }}>
              {`${conflicts.length} Multi-Attendance Conflict${conflicts.length === 1 ? "" : "s"} Need Review`}
            </Text>
            <Text style={{ color: p.textSecondary, fontSize: 12 }}>
              Open Profile → Cloud Sync &amp; Account to resolve safely without
              losing local data.
            </Text>
          </Card>
        </Pressable>
      ) : syncStatus.status === "auth-required" ? (
        <Pressable onPress={() => router.push("/auth?from=dashboard")}>
          <Card
            style={{
              borderColor: p.danger,
              backgroundColor: p.dangerSoft,
              gap: 4,
            }}
          >
            <Text style={{ color: p.danger, fontSize: 13, fontWeight: "800" }}>
              Cloud Session Expired — Tap to Sign In Again
            </Text>
            <Text style={{ color: p.textSecondary, fontSize: 12 }}>
              Open Cloud Sync &amp; Account to sign back in without losing local
              attendance records.
            </Text>
          </Card>
        </Pressable>
      ) : null}

      {/* Overall Health Card */}
      <Card
        style={[
          styles.heroCard,
          {
            backgroundColor: p.hero,
            borderColor: p.hero,
            padding: 0,
            overflow: "hidden",
          },
        ]}
      >
        <Image
          source={
            p.mode === "dark"
              ? require("@/assets/images/dark-hero-gradient.png")
              : require("@/assets/images/green-hero-gradient.png")
          }
          contentFit="cover"
          style={styles.gradient}
        />
        <View style={{ padding: 16, gap: 12 }}>
          <View style={styles.heroTop}>
            <View>
              <Text
                style={[styles.heroLabel, { color: p.heroText, opacity: 0.78 }]}
              >
                Overall Attendance
              </Text>
              <View style={styles.heroPercentRow}>
                <Text
                  style={[
                    styles.heroPercent,
                    {
                      color: !overall.hasEligibleSessions
                        ? p.heroText
                        : overall.isOnTrack
                          ? p.heroAccent
                          : p.heroDanger,
                    },
                  ]}
                >
                  {overall.hasEligibleSessions
                    ? `${overall.percentage.toFixed(1)}%`
                    : "--"}
                </Text>
                <Badge
                  label={
                    !overall.hasEligibleSessions
                      ? `Target ${target}%`
                      : overall.isOnTrack
                        ? `On Track (${overall.safeBunks} bunks left)`
                        : `Need ${overall.classesNeededToRecover} classes`
                  }
                  tone={
                    !overall.hasEligibleSessions
                      ? "neutral"
                      : overall.isOnTrack
                        ? "success"
                        : "danger"
                  }
                />
              </View>
            </View>
          </View>

          <ProgressBar
            value={overall.percentage}
            target={target}
            height={8}
            color={p.heroAccent}
            trackColor="rgba(255,255,255,0.22)"
          />

          <View style={styles.heroStats}>
            <StatPill
              label="Present"
              value={String(overall.presentCount)}
              color={p.heroAccent}
            />
            <View style={[styles.statDivider, { backgroundColor: p.border }]} />
            <StatPill
              label="Absent"
              value={String(overall.absentCount)}
              color={p.heroDanger}
            />
            <View style={[styles.statDivider, { backgroundColor: p.border }]} />
            <StatPill
              label="Cancelled"
              value={String(overall.cancelledCount)}
              color={p.heroWarning}
            />
            <View style={[styles.statDivider, { backgroundColor: p.border }]} />
            <StatPill
              label="Pending"
              value={String(overall.pendingCount)}
              color={p.heroText}
            />
          </View>

          {state.settings.splitTheoryPractical ? (
            <View
              style={[
                styles.splitRow,
                { borderTopColor: "rgba(255,255,255,0.2)" },
              ]}
            >
              <View style={styles.splitBox}>
                <Text
                  style={[
                    styles.splitLabel,
                    { color: p.heroText, opacity: 0.78 },
                  ]}
                >
                  Theory
                </Text>
                <Text style={[styles.splitVal, { color: p.heroText }]}>
                  {theory.hasEligibleSessions
                    ? `${theory.percentage.toFixed(1)}%`
                    : "--"}{" "}
                  <Text
                    style={[
                      styles.splitCount,
                      { color: p.heroText, opacity: 0.74 },
                    ]}
                  >
                    ({theory.presentCount}/{theory.totalEligibleSessions})
                  </Text>
                </Text>
              </View>
              <View
                style={[
                  styles.splitDivider,
                  { backgroundColor: "rgba(255,255,255,0.2)" },
                ]}
              />
              <View style={styles.splitBox}>
                <Text
                  style={[
                    styles.splitLabel,
                    { color: p.heroText, opacity: 0.78 },
                  ]}
                >
                  Practical / Lab
                </Text>
                <Text style={[styles.splitVal, { color: p.heroText }]}>
                  {practical.hasEligibleSessions
                    ? `${practical.percentage.toFixed(1)}%`
                    : "--"}{" "}
                  <Text
                    style={[
                      styles.splitCount,
                      { color: p.heroText, opacity: 0.74 },
                    ]}
                  >
                    ({practical.presentCount}/{practical.totalEligibleSessions})
                  </Text>
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      </Card>

      {/* Low Attendance Warnings */}
      {warnings.length > 0 ? (
        <View style={{ gap: 10 }}>
          <SectionTitle title="Attendance Warnings" />
          <Card style={{ padding: 0, overflow: "hidden" }}>
            {warnings.slice(0, 3).map((w, idx) => (
              <View
                key={w.id}
                style={[
                  styles.warnRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: p.border },
                ]}
              >
                <View style={styles.warnHeader}>
                  <Ionicons name="warning-outline" size={16} color={p.danger} />
                  <Text
                    style={[styles.warnTitle, { color: p.danger }]}
                    numberOfLines={1}
                  >
                    {w.label} • {w.percentage.toFixed(1)}%
                  </Text>
                </View>
                <Text style={[styles.warnText, { color: p.textSecondary }]}>
                  {w.recoveryHint}
                </Text>
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      {/* Today's Classes */}
      <SectionTitle
        title="Today's Schedule"
        rightText="All Days"
        onRightPress={() => router.navigate("/(tabs)/attendance")}
      />

      {state.slots.length === 0 ? (
        <EmptyState
          icon="calendar-outline"
          title="No Timetable Added Yet"
          message="Import your college timetable text or add slots in the Timetable tab to start marking attendance."
          actionTitle="Import Timetable Text"
          onAction={() => router.push("/timetable-import")}
        />
      ) : todaySchedule.holiday && todaySchedule.classes.length === 0 ? (
        <EmptyState
          icon="sunny-outline"
          title={todaySchedule.holiday.title}
          message="Today is marked as a holiday. Enjoy your break!"
        />
      ) : todaySchedule.classes.length === 0 ? (
        <EmptyState
          icon="cafe-outline"
          title={
            activeSemester && todayISO < activeSemester.startDate
              ? "Semester Has Not Started Yet"
              : "No Classes Scheduled Today"
          }
          message={
            activeSemester && todayISO < activeSemester.startDate
              ? `Your timetable starts ${formatDisplayDate(parseISODateLocal(activeSemester.startDate))}. You can review Monday's classes in the Timetable tab.`
              : `There are no verified classes scheduled for ${todaySchedule.dayLabel}. Other days remain available in the Timetable tab.`
          }
          actionTitle="Open Timetable"
          onAction={() => router.push("/(tabs)/timetable")}
        />
      ) : (
        <View style={{ gap: 10 }}>
          {todaySchedule.items.map((item) => {
            if (item.kind === "free") {
              return (
                <View
                  key={item.id}
                  style={[
                    styles.freeStrip,
                    { backgroundColor: p.cardMuted, borderColor: p.border },
                  ]}
                >
                  <Ionicons name="cafe-outline" size={14} color={p.textMuted} />
                  <Text style={[styles.freeText, { color: p.textMuted }]}>
                    Free break • {item.startTime}–{item.endTime} (
                    {formatDurationMinutes(item.durationMinutes)})
                  </Text>
                </View>
              );
            }

            const slotKey = item.slotId ?? item.id;
            const currentStatus =
              recordStatusMap.get(slotKey) ??
              (item.exceptionType === "cancelled" ? "CANCELLED" : "NOT_MARKED");

            return (
              <ClassAttendanceCard
                key={item.id}
                item={item}
                currentStatus={currentStatus}
                isHoliday={Boolean(todaySchedule.holiday)}
                onPressSubjectId={handlePressSubjectId}
                onMarkItem={handleMarkClass}
              />
            );
          })}
        </View>
      )}

    </ScrollView>
  );
}

function StatPill({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  const p = useAppPalette();
  return (
    <View style={styles.statPill}>
      <Text style={[styles.statVal, { color }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: p.heroText, opacity: 0.76 }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  gradient: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  container: { padding: 16, gap: 24, paddingBottom: 112 },
  greetingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  greetingSub: { fontSize: 13, fontWeight: "600" },
  greetingTitle: { fontSize: 22, fontWeight: "800", marginTop: 2 },
  parsePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  parsePillText: { fontSize: 13, fontWeight: "700" },
  heroCard: { gap: 12 },
  heroTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  heroLabel: { fontSize: 13, fontWeight: "600" },
  heroPercentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
  },
  heroPercent: { fontSize: 34, fontWeight: "800" },
  heroStats: { flexDirection: "row", alignItems: "center", paddingVertical: 4 },
  statPill: { flex: 1, paddingVertical: 4, alignItems: "center", gap: 2 },
  statDivider: { width: 1, height: 26 },
  statVal: { fontSize: 16, fontWeight: "800" },
  statLabel: { fontSize: 11, fontWeight: "600" },
  splitRow: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    paddingTop: 12,
  },
  splitBox: { flex: 1, alignItems: "center" },
  splitDivider: { width: 1, height: 28 },
  splitLabel: { fontSize: 12, fontWeight: "600" },
  splitVal: { fontSize: 16, fontWeight: "800", marginTop: 2 },
  splitCount: { fontSize: 12, fontWeight: "500" },
  warnRow: { padding: 12, gap: 4 },
  warnHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  warnTitle: { fontSize: 13, fontWeight: "700", flex: 1 },
  warnText: { fontSize: 13, lineHeight: 18 },
  freeStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  freeText: { fontSize: 12, fontWeight: "600" },
});
