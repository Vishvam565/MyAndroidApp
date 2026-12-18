import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useFloatingTabBarClearance } from '@/components/FloatingTabBar';
import { ClassAttendanceCard } from '@/components/attend/ClassAttendanceCard';
import {
  confirmHolidayAction,
  HolidayModal,
} from '@/components/attend/HolidayModal';
import {
  Card,
  EmptyState,
} from '@/components/attend/UiPrimitives';
import { useAppPalette } from '@/constants/palette';
import {
  useAttendanceActions,
  useAttendanceData,
} from '@/context/AttendanceContext';
import type { AttendanceStatus } from '@/types/domain';
import { isSlotEffectiveOnDate, slotMatchesCohortFilter } from '@/utils/cohortFilters';
import { formatDisplayDate, parseISODateLocal, shiftISODate } from '@/utils/date';
import {
  buildDailyRecordStatusMap,
  buildDailySchedule,
  type DailyClassItem,
} from '@/utils/scheduleEngine';

export default function AttendanceScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string; jump?: string }>();
  const { state, todayISO, isHydrated, storageError } = useAttendanceData();
  const {
    markAttendance,
    previewHoliday,
    markHoliday,
    removeHoliday,
    retryHydration,
  } = useAttendanceActions();

  const paramDate =
    typeof params.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.date)
      ? params.date
      : undefined;
  const paramJump = typeof params.jump === 'string' ? params.jump : '';
  const paramKey = `${paramDate ?? ''}:${paramJump}`;
  const [manualDateState, setManualDateState] = useState<{
    paramKey: string;
    date: string;
  } | null>(null);
  const selectedDateISO =
    manualDateState && manualDateState.paramKey === paramKey
      ? manualDateState.date
      : (paramDate ?? todayISO);
  const setSelectedDateISO = useCallback(
    (updater: string | ((prev: string) => string)) => {
      setManualDateState((prev) => {
        const current =
          prev && prev.paramKey === paramKey ? prev.date : (paramDate ?? todayISO);
        const nextDate = typeof updater === 'function' ? updater(current) : updater;
        return { paramKey, date: nextDate };
      });
    },
    [paramDate, paramKey, todayISO],
  );
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const listTopYRef = useRef(0);
  const cardTopYRef = useRef<Record<string, number>>({});
  const lastHandledJumpRef = useRef<string | null>(null);

  const activeHolidaysCount = useMemo(
    () => state.holidays.filter((h) => !h.deletedAt).length,
    [state.holidays],
  );

  const handlePressSubjectId = useCallback(
    (subjectId: string) => {
      router.push({ pathname: '/subject/[id]', params: { id: subjectId } });
    },
    [router],
  );

  const handleMarkClass = useCallback(
    (cls: DailyClassItem, status: AttendanceStatus) =>
      markAttendance({
        dateISO: selectedDateISO,
        slotId: cls.slotId ?? cls.id,
        subjectId: cls.subjectId,
        status,
        slotType: cls.slotType,
        startTime: cls.startTime,
        endTime: cls.endTime,
        subjectCode: cls.subjectCode,
        subjectName: cls.subjectName,
      }),
    [markAttendance, selectedDateISO],
  );

  const [minuteTick, setMinuteTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setMinuteTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const schedule = useMemo(
    () => {
      void minuteTick;
      return buildDailySchedule({
        targetDate: parseISODateLocal(selectedDateISO),
        todayDate: new Date(),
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
    },
    [
      minuteTick,
      selectedDateISO,
      state.slots,
      state.semesters,
      state.subjects,
      state.holidays,
      state.exceptions,
      state.attendanceRecords,
      state.profile?.division,
      state.profile?.batch,
    ],
  );

  const recordStatusMap = useMemo(
    () => buildDailyRecordStatusMap(state.attendanceRecords, selectedDateISO),
    [state.attendanceRecords, selectedDateISO],
  );

  const dayFilterDiagnostic = useMemo(() => {
    if (schedule.classes.length > 0) return null;
    const sameDaySlots = state.slots.filter(
      (s) => !s.deletedAt && s.isVerified !== false && s.dayOfWeek === schedule.dayOfWeek,
    );
    if (sameDaySlots.length === 0) return null;
    const cohortMatched = sameDaySlots.filter((s) =>
      slotMatchesCohortFilter(s, {
        division: state.profile?.division,
        batch: state.profile?.batch,
      }),
    );
    if (cohortMatched.length === 0) {
      const div = state.profile?.division || 'not set';
      const batch = state.profile?.batch || 'not set';
      return `${sameDaySlots.length} class${sameDaySlots.length === 1 ? '' : 'es'} exist on ${schedule.dayLabel}, but none match your profile cohort (Div ${div} / ${batch}). Check Profile or Timetable filters.`;
    }
    const semMap = new Map(
      state.semesters.filter((s) => !s.deletedAt).map((s) => [s.id, s]),
    );
    const effective = cohortMatched.filter((s) =>
      isSlotEffectiveOnDate(s, selectedDateISO, semMap),
    );
    if (effective.length === 0) {
      const futureStart = cohortMatched
        .map((s) => s.effectiveFrom ?? semMap.get(s.semesterId)?.startDate)
        .filter((d): d is string => Boolean(d && d > selectedDateISO))
        .sort()[0];
      if (futureStart) {
        return `Your ${schedule.dayLabel} timetable is scheduled to take effect on ${formatDisplayDate(parseISODateLocal(futureStart))} (${futureStart}).`;
      }
      return `${cohortMatched.length} ${schedule.dayLabel} class${cohortMatched.length === 1 ? '' : 'es'} fall outside the active semester or version date range.`;
    }
    return null;
  }, [
    schedule.classes.length,
    schedule.dayLabel,
    schedule.dayOfWeek,
    selectedDateISO,
    state.profile?.batch,
    state.profile?.division,
    state.semesters,
    state.slots,
  ]);

  const activeSubjectsCount = useMemo(
    () => state.subjects.filter((s) => !s.deletedAt).length,
    [state.subjects],
  );

  const tabBarClearance = useFloatingTabBarClearance();

  const targetPendingClassId = useMemo(() => {
    if (!paramJump || schedule.holiday) return null;
    const match = schedule.classes.find((cls) => {
      const slotKey = cls.slotId ?? cls.id;
      const status =
        recordStatusMap.get(slotKey) ??
        (cls.exceptionType === 'cancelled' ? 'CANCELLED' : 'NOT_MARKED');
      return status === 'NOT_MARKED';
    });
    return match?.id ?? null;
  }, [paramJump, schedule.classes, schedule.holiday, recordStatusMap]);

  const scrollToPendingClass = useCallback(() => {
    if (!paramJump || !targetPendingClassId) return;
    if (lastHandledJumpRef.current === paramJump) return;
    const cardY = cardTopYRef.current[targetPendingClassId];
    if (cardY === undefined) return;
    lastHandledJumpRef.current = paramJump;
    const targetY = Math.max(0, listTopYRef.current + cardY - 12);
    scrollViewRef.current?.scrollTo({ y: targetY, animated: true });
  }, [paramJump, targetPendingClassId]);

  useEffect(() => {
    scrollToPendingClass();
  }, [scrollToPendingClass]);

  if (!isHydrated) {
    return (
      <View style={[styles.centerState, { backgroundColor: p.background }]}>
        <ActivityIndicator size="large" color={p.primary} />
        <Text style={[styles.centerStateText, { color: p.textSecondary }]}>
          Loading attendance &amp; timetable…
        </Text>
      </View>
    );
  }

  if (storageError) {
    return (
      <View style={[styles.centerState, { backgroundColor: p.background }]}>
        <EmptyState
          icon="cloud-offline-outline"
          title="Could Not Load Attendance"
          message={storageError}
          actionTitle="Retry"
          onAction={() => void retryHydration()}
        />
      </View>
    );
  }

  return (
    <ScrollView
      ref={scrollViewRef}
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={[styles.container, { paddingBottom: tabBarClearance }]}>
      {/* Date Switcher */}
      <Card style={styles.dateCard}>
        <Pressable
          onPress={() => setSelectedDateISO((d) => shiftISODate(d, -1))}
          style={[styles.navBtn, { backgroundColor: p.cardMuted }]}>
          <Ionicons name="chevron-back" size={20} color={p.text} />
        </Pressable>

        <View style={styles.dateCenter}>
          <Text style={[styles.dateDay, { color: p.text }]}>
            {schedule.isToday ? 'Today' : schedule.dayLabel}
          </Text>
          <Text style={[styles.dateSub, { color: p.textSecondary }]}>
            {schedule.displayDate} • {selectedDateISO}
          </Text>
        </View>

        <Pressable
          onPress={() => setSelectedDateISO((d) => shiftISODate(d, 1))}
          style={[styles.navBtn, { backgroundColor: p.cardMuted }]}>
          <Ionicons name="chevron-forward" size={20} color={p.text} />
        </Pressable>
      </Card>

      <View style={styles.dateActions}>
        <View style={styles.dateActionRow}>
          {selectedDateISO !== todayISO ? (
            <Pressable
              onPress={() => setSelectedDateISO(todayISO)}
              style={[
                styles.smallChip,
                styles.dateActionBtn,
                { backgroundColor: p.primarySoft, borderColor: p.border },
              ]}>
              <Text style={[styles.smallChipText, { color: p.primary }]} numberOfLines={1}>
                Jump to Today
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setHolidayModalOpen(true)}
            style={[
              styles.smallChip,
              styles.dateActionBtn,
              { backgroundColor: p.cardMuted, borderColor: p.border },
            ]}>
            <Ionicons name="calendar-outline" size={15} color={p.textSecondary} />
            <Text style={[styles.smallChipText, { color: p.textSecondary }]} numberOfLines={1}>
              Holidays{activeHolidaysCount > 0 ? ` (${activeHolidaysCount})` : ''}
            </Text>
          </Pressable>
        </View>
        <View style={styles.dateActionRow}>
          <Pressable
            onPress={() => {
              if (schedule.holiday) {
                confirmHolidayAction({
                  title: 'Remove Holiday',
                  message: `Cancel "${schedule.holiday.title}" on ${selectedDateISO} and restore scheduled classes? Previously recorded Present/Absent attendance will be preserved.`,
                  confirmLabel: 'Remove Holiday',
                  destructive: true,
                  onConfirm: () => removeHoliday(schedule.holiday!.id),
                });
                return;
              }
              const impact = previewHoliday(selectedDateISO);
              const backupNote =
                impact.existingMarkedSessions.length > 0
                  ? `\n\nNote: ${impact.existingMarkedSessions.length} session(s) already have recorded attendance. Their prior status will be safely backed up and restored if you remove this holiday.`
                  : '';
              confirmHolidayAction({
                title: 'Mark Holiday',
                message: `Mark this date as a holiday? All scheduled theory and practical classes for this date will be marked No Class.${backupNote}`,
                confirmLabel: 'Mark Holiday',
                onConfirm: () => markHoliday(selectedDateISO),
              });
            }}
            style={[
              styles.smallChip,
              styles.dateActionBtn,
              {
                backgroundColor: schedule.holiday ? p.warningSoft : p.cardMuted,
                borderColor: schedule.holiday ? p.warning : p.border,
              },
            ]}>
            <Ionicons
              name={schedule.holiday ? 'sunny' : 'sunny-outline'}
              size={15}
              color={schedule.holiday ? p.warning : p.textSecondary}
            />
            <Text
              style={[
                styles.smallChipText,
                { color: schedule.holiday ? p.warning : p.textSecondary },
              ]}
              numberOfLines={1}>
              {schedule.holiday ? 'Remove Holiday' : 'Mark Holiday'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Daily Classes */}
      {schedule.holiday && schedule.classes.length === 0 ? (
        <EmptyState
          icon="sunny-outline"
          title={schedule.holiday.title}
          message={`This date (${schedule.dayLabel}) is marked as a holiday. No classes were scheduled on ${schedule.dayLabel}. Tap 'Manage Holidays' to mark a weekday or 'Remove Holiday' above.`}
          actionTitle="Manage Holidays"
          onAction={() => setHolidayModalOpen(true)}
        />
      ) : schedule.classes.length === 0 ? (
        activeSubjectsCount === 0 ? (
          <EmptyState
            icon="calendar-clear-outline"
            title="No subjects found"
            message="No subjects found, upload a timetable."
            actionTitle="Upload Timetable"
            onAction={() => router.push('/timetable-import')}
          />
        ) : (
          <EmptyState
            icon="calendar-clear-outline"
            title={`No Classes on ${schedule.dayLabel}`}
            message={
              dayFilterDiagnostic ??
              `No classes scheduled for ${schedule.dayLabel}. Use Timetable to view or add classes, or Mark Holiday above if the college is closed.`
            }
            actionTitle="Open Timetable"
            onAction={() => router.push('/(tabs)/timetable')}
          />
        )
      ) : (
        <View
          style={{ gap: 10 }}
          onLayout={(e) => {
            listTopYRef.current = e.nativeEvent.layout.y;
            scrollToPendingClass();
          }}>
          {schedule.holiday ? (
            <Card
              style={[
                styles.holidayBanner,
                { backgroundColor: p.warningSoft, borderColor: p.warning },
              ]}>
              <View style={styles.holidayBannerTop}>
                <View style={styles.holidayBannerTitleRow}>
                  <Ionicons name="sunny" size={16} color={p.warning} />
                  <Text style={[styles.holidayBannerTitle, { color: p.text }]}>
                    {schedule.holiday.title}
                  </Text>
                </View>
                <Pressable onPress={() => setHolidayModalOpen(true)} hitSlop={8}>
                  <Text style={[styles.smallChipText, { color: p.primary }]}>Manage</Text>
                </Pressable>
              </View>
              <Text style={[styles.holidayBannerSub, { color: p.textSecondary }]}>
                All scheduled theory and practical/lab classes on this date are marked No Class and excluded from attendance calculations.
              </Text>
            </Card>
          ) : null}
          {schedule.classes.map((cls) => {
            const slotKey = cls.slotId ?? cls.id;
            const currentStatus =
              recordStatusMap.get(slotKey) ??
              (cls.exceptionType === 'cancelled' ? 'CANCELLED' : 'NOT_MARKED');

            return (
              <View
                key={cls.id}
                onLayout={(e) => {
                  cardTopYRef.current[cls.id] = e.nativeEvent.layout.y;
                  if (cls.id === targetPendingClassId) {
                    scrollToPendingClass();
                  }
                }}>
                <ClassAttendanceCard
                  item={cls}
                  currentStatus={currentStatus}
                  isHoliday={Boolean(schedule.holiday)}
                  onPressSubjectId={handlePressSubjectId}
                  onMarkItem={handleMarkClass}
                />
              </View>
            );
          })}
        </View>
      )}
      <HolidayModal
        visible={holidayModalOpen}
        initialDateISO={selectedDateISO}
        onClose={() => setHolidayModalOpen(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 112 },
  dateCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  navBtn: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  dateCenter: { alignItems: 'center' },
  dateDay: { fontSize: 16, fontWeight: '800' },
  dateSub: { fontSize: 12, marginTop: 2 },
  dateActions: { gap: 8 },
  dateActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateActionBtn: {
    flex: 1,
    minHeight: 40,
    justifyContent: 'center',
    borderWidth: 1,
  },
  holidayBanner: { gap: 4, padding: 12 },
  holidayBannerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  holidayBannerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  holidayBannerTitle: { fontSize: 14, fontWeight: '800' },
  holidayBannerSub: { fontSize: 12, lineHeight: 17 },
  smallChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 999,
  },
  smallChipText: { fontSize: 13, fontWeight: '700' },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  centerStateText: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
});
