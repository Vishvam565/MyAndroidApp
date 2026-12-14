import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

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
import { useAttendance } from '@/context/AttendanceContext';
import type { AttendanceStatus } from '@/types/domain';
import { getTodayISODate, parseISODateLocal, shiftISODate } from '@/utils/date';
import { buildDailySchedule, type DailyClassItem } from '@/utils/scheduleEngine';

export default function AttendanceScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const {
    state,
    markAttendance,
    previewHoliday,
    markHoliday,
    removeHoliday,
  } = useAttendance();

  const todayISO = getTodayISODate();
  const [selectedDateISO, setSelectedDateISO] = useState(todayISO);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);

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

  const schedule = useMemo(
    () =>
      buildDailySchedule({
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
      }),
    [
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

  const recordStatusMap = useMemo(() => {
    const map = new Map<string, AttendanceStatus>();
    for (const rec of state.attendanceRecords) {
      if (rec.date === selectedDateISO) {
        map.set(rec.slotId, rec.status);
      }
    }
    return map;
  }, [state.attendanceRecords, selectedDateISO]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={styles.container}>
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
        <EmptyState
          icon="calendar-clear-outline"
          title={`No Classes on ${schedule.dayLabel}`}
          message="Add slots in the Timetable tab or parse your college timetable."
          actionTitle="Open Timetable"
          onAction={() => router.push('/(tabs)/timetable')}
        />
      ) : (
        <View style={{ gap: 10 }}>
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
              <ClassAttendanceCard
                key={cls.id}
                item={cls}
                currentStatus={currentStatus}
                isHoliday={Boolean(schedule.holiday)}
                onPressSubjectId={handlePressSubjectId}
                onMarkItem={handleMarkClass}
              />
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
});
