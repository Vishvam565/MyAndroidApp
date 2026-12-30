import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useFloatingTabBarClearance } from "@/components/FloatingTabBar";
import {
  AttendanceWarningIcon,
  classifyAttendanceWarningSeverity,
} from "@/components/attend/AttendanceWarningIcon";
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
import {
  useAttendanceActions,
  useAttendanceData,
  useAttendanceSync,
} from "@/context/AttendanceContext";
import type { AttendanceStatus } from "@/types/domain";
import { isSlotEffectiveOnDate, slotMatchesCohortFilter } from "@/utils/cohortFilters";
import {
  formatDisplayDate,
  formatDurationMinutes,
  parseISODateLocal,
} from "@/utils/date";
import {
  buildDailyRecordStatusMap,
  buildDailySchedule,
  type DailyClassItem,
} from "@/utils/scheduleEngine";

export default function DashboardScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const {
    state,
    activeSemester,
    overallReport,
    warnings,
    todayISO,
  } = useAttendanceData();
  const { syncStatus, conflicts } = useAttendanceSync();
  const { markAttendance, syncNow } = useAttendanceActions();

  const target =
    state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;

  const [minuteTick, setMinuteTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setMinuteTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const todaySchedule = useMemo(() => {
    void minuteTick;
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
    minuteTick,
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

  const recordStatusMap = useMemo(
    () => buildDailyRecordStatusMap(state.attendanceRecords, todayISO),
    [state.attendanceRecords, todayISO],
  );

  const todayFilterDiagnostic = useMemo(() => {
    if (todaySchedule.classes.length > 0) return null;
    const sameDaySlots = state.slots.filter(
      (s) =>
        !s.deletedAt &&
        s.isVerified !== false &&
        s.dayOfWeek === todaySchedule.dayOfWeek,
    );
    if (sameDaySlots.length === 0) return null;
    const cohortMatched = sameDaySlots.filter((s) =>
      slotMatchesCohortFilter(s, {
        division: state.profile?.division,
        batch: state.profile?.batch,
      }),
    );
    if (cohortMatched.length === 0) {
      const div = state.profile?.division || "not set";
      const batch = state.profile?.batch || "not set";
      return `${sameDaySlots.length} class${sameDaySlots.length === 1 ? "" : "es"} exist on ${todaySchedule.dayLabel}, but none match your profile cohort (Div ${div} / ${batch}). Check Profile or Timetable filters.`;
    }
    const semMap = new Map(
      state.semesters.filter((s) => !s.deletedAt).map((s) => [s.id, s]),
    );
    const effective = cohortMatched.filter((s) =>
      isSlotEffectiveOnDate(s, todayISO, semMap),
    );
    if (effective.length === 0) {
      const futureStart = cohortMatched
        .map((s) => s.effectiveFrom ?? semMap.get(s.semesterId)?.startDate)
        .filter((d): d is string => Boolean(d && d > todayISO))
        .sort()[0];
      if (futureStart) {
        return `Your ${todaySchedule.dayLabel} timetable starts ${formatDisplayDate(parseISODateLocal(futureStart))} (${futureStart}).`;
      }
      return `${cohortMatched.length} ${todaySchedule.dayLabel} class${cohortMatched.length === 1 ? "" : "es"} fall outside the active semester or version date range.`;
    }
    return null;
  }, [
    state.profile?.batch,
    state.profile?.division,
    state.semesters,
    state.slots,
    todayISO,
    todaySchedule.classes.length,
    todaySchedule.dayLabel,
    todaySchedule.dayOfWeek,
  ]);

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

  const [pendingModalOpen, setPendingModalOpen] = useState(false);

  const handlePressPending = useCallback(() => {
    setPendingModalOpen(true);
  }, []);

  const pendingSessions = useMemo(() => {
    return [...overallReport.pendingSessions].sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (a.startTime ?? "").localeCompare(b.startTime ?? ""),
    );
  }, [overallReport.pendingSessions]);

  const { overall, theory, practical } = overallReport;
  const tabBarClearance = useFloatingTabBarClearance();

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: p.background }}
        contentContainerStyle={[styles.container, { paddingBottom: tabBarClearance }]}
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
              Sync failed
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
              Login required — Tap to Sign In Again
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
              onPress={handlePressPending}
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
            {warnings.slice(0, 3).map((w, idx) => {
              const severity = classifyAttendanceWarningSeverity({
                percentage: w.percentage,
                threshold: w.threshold,
                hasEligibleSessions: w.countedSessions > 0,
              });
              const titleColor =
                severity === "below-target"
                  ? p.danger
                  : severity === "approaching"
                    ? p.warning
                    : p.textSecondary;

              const handlePressWarning = () => {
                Alert.alert(
                  `${w.label} • ${w.percentage.toFixed(1)}%`,
                  `${w.explanation}\n\nTarget: ${w.threshold}% (${w.presentCount}/${w.countedSessions} counted)\n\n${w.recoveryHint}`,
                  [
                    { text: "Close", style: "cancel" },
                    {
                      text: w.subjectId ? "Open Subject" : "Open Attendance",
                      onPress: () => {
                        if (w.subjectId) {
                          router.push({
                            pathname: "/subject/[id]",
                            params: { id: w.subjectId },
                          });
                        } else {
                          router.navigate("/(tabs)/attendance");
                        }
                      },
                    },
                  ],
                );
              };

              return (
                <Pressable
                  key={w.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Attendance warning for ${w.label}, ${w.percentage.toFixed(1)} percent. Tap for details.`}
                  onPress={handlePressWarning}
                  style={({ pressed }) => [
                    styles.warnRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: p.border,
                    },
                    pressed && { backgroundColor: p.cardMuted },
                  ]}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <AttendanceWarningIcon severity={severity} size={17} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={[styles.warnTitle, { color: titleColor }]}
                        numberOfLines={1}
                      >
                        {w.label} • {w.percentage.toFixed(1)}%
                      </Text>
                      <Text
                        style={[styles.warnText, { color: p.textSecondary }]}
                        numberOfLines={2}
                      >
                        {w.recoveryHint}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={p.textMuted}
                    />
                  </View>
                </Pressable>
              );
            })}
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
            todayFilterDiagnostic
              ? todayFilterDiagnostic
              : activeSemester && todayISO < activeSemester.startDate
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

      <Modal
        visible={pendingModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setPendingModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: p.background, borderColor: p.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: p.text }]}>
                  Pending Classes ({pendingSessions.length})
                </Text>
                <Text style={[styles.modalSub, { color: p.textSecondary }]}>
                  Unmarked classes waiting for attendance
                </Text>
              </View>
              <Pressable
                onPress={() => setPendingModalOpen(false)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close pending classes"
                style={[styles.modalCloseBtn, { backgroundColor: p.cardMuted }]}
              >
                <Ionicons name="close" size={18} color={p.text} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalList}
              showsVerticalScrollIndicator={false}
            >
              {pendingSessions.length === 0 ? (
                <EmptyState
                  icon="checkmark-done-circle-outline"
                  title="No pending classes"
                  message="All scheduled classes in this semester have been marked."
                />
              ) : (
                pendingSessions.map((session) => {
                  const slotKey =
                    session.slotId ??
                    (session.id?.startsWith("pending__")
                      ? session.id.split("__").slice(2).join("__")
                      : session.id ?? session.subjectId);
                  const typeLabel =
                    session.slotType === "lab"
                      ? "Lab"
                      : session.slotType === "tutorial"
                        ? "Tut"
                        : session.slotType === "activity"
                          ? "Activity"
                          : "Theory";

                  return (
                    <Card
                      key={session.id ?? `${session.date}__${slotKey}`}
                      style={styles.pendingCard}
                    >
                      <View style={styles.pendingCardTop}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={styles.pendingBadgeRow}>
                            {session.subjectCode ? (
                              <Text
                                style={[
                                  styles.pendingCode,
                                  { color: p.primary },
                                ]}
                              >
                                {session.subjectCode}
                              </Text>
                            ) : null}
                            <Badge
                              label={typeLabel}
                              tone={
                                session.slotType === "lab"
                                  ? "primary"
                                  : "neutral"
                              }
                            />
                          </View>
                          <Text
                            style={[styles.pendingName, { color: p.text }]}
                            numberOfLines={2}
                          >
                            {session.subjectName ?? "Scheduled Class"}
                          </Text>
                        </View>
                        <Badge label="Pending" tone="warning" />
                      </View>

                      <Text
                        style={[styles.pendingMeta, { color: p.textSecondary }]}
                      >
                        {formatDisplayDate(parseISODateLocal(session.date))}
                        {session.startTime && session.endTime
                          ? ` • ${session.startTime} – ${session.endTime}`
                          : ""}
                        {session.room ? ` • ${session.room}` : ""}
                        {session.batch ? ` • Batch ${session.batch}` : ""}
                      </Text>

                      <View style={styles.pendingActionsRow}>
                        <Pressable
                          onPress={() =>
                            markAttendance({
                              dateISO: session.date,
                              slotId: slotKey,
                              subjectId: session.subjectId,
                              status: "PRESENT",
                              slotType: session.slotType,
                              startTime: session.startTime,
                              endTime: session.endTime,
                              subjectCode: session.subjectCode,
                              subjectName: session.subjectName,
                            })
                          }
                          style={[
                            styles.pendingActionBtn,
                            {
                              backgroundColor: p.successSoft,
                              borderColor: p.success,
                            },
                          ]}
                        >
                          <Ionicons
                            name="checkmark-circle"
                            size={15}
                            color={p.success}
                          />
                          <Text
                            style={[
                              styles.pendingActionText,
                              { color: p.success },
                            ]}
                          >
                            Present
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            markAttendance({
                              dateISO: session.date,
                              slotId: slotKey,
                              subjectId: session.subjectId,
                              status: "ABSENT",
                              slotType: session.slotType,
                              startTime: session.startTime,
                              endTime: session.endTime,
                              subjectCode: session.subjectCode,
                              subjectName: session.subjectName,
                            })
                          }
                          style={[
                            styles.pendingActionBtn,
                            {
                              backgroundColor: p.dangerSoft,
                              borderColor: p.danger,
                            },
                          ]}
                        >
                          <Ionicons
                            name="close-circle"
                            size={15}
                            color={p.danger}
                          />
                          <Text
                            style={[
                              styles.pendingActionText,
                              { color: p.danger },
                            ]}
                          >
                            Absent
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            markAttendance({
                              dateISO: session.date,
                              slotId: slotKey,
                              subjectId: session.subjectId,
                              status: "CANCELLED",
                              slotType: session.slotType,
                              startTime: session.startTime,
                              endTime: session.endTime,
                              subjectCode: session.subjectCode,
                              subjectName: session.subjectName,
                            })
                          }
                          style={[
                            styles.pendingActionBtn,
                            {
                              backgroundColor: p.warningSoft,
                              borderColor: p.warning,
                            },
                          ]}
                        >
                          <Ionicons name="ban" size={15} color={p.warning} />
                          <Text
                            style={[
                              styles.pendingActionText,
                              { color: p.warning },
                            ]}
                          >
                            No Class
                          </Text>
                        </Pressable>
                      </View>
                    </Card>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

function StatPill({
  label,
  value,
  color,
  onPress,
}: {
  label: string;
  value: string;
  color: string;
  onPress?: () => void;
}) {
  const p = useAppPalette();
  const content = (
    <>
      <Text style={[styles.statVal, { color }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: p.heroText, opacity: 0.76 }]}>
        {label}
      </Text>
    </>
  );
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`${value} ${label}`}
        style={styles.statPill}
      >
        {content}
      </Pressable>
    );
  }
  return <View style={styles.statPill}>{content}</View>;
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
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    maxHeight: "82%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: "800" },
  modalSub: { fontSize: 12, marginTop: 2 },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  modalList: { gap: 10, paddingBottom: 16 },
  pendingCard: { gap: 8, padding: 12 },
  pendingCardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  pendingBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  pendingCode: { fontSize: 11, fontWeight: "800" },
  pendingName: { fontSize: 14, fontWeight: "700" },
  pendingMeta: { fontSize: 12, lineHeight: 16 },
  pendingActionsRow: { flexDirection: "row", gap: 8, marginTop: 2 },
  pendingActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  pendingActionText: { fontSize: 12, fontWeight: "700" },
});
