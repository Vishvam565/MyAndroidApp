import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useFloatingTabBarClearance } from "@/components/FloatingTabBar";
import {
  ActionButton,
  Badge,
  Card,
  Chip,
  EmptyState,
} from "@/components/attend/UiPrimitives";
import { HolidayModal } from "@/components/attend/HolidayModal";
import {
  ORDERED_WEEKDAYS,
  WEEKDAY_LABELS,
  WEEKDAY_SHORT,
} from "@/constants/app";
import { useAppPalette } from "@/constants/palette";
import { useAttendance } from "@/context/AttendanceContext";
import type { DayOfWeek, SlotType } from "@/types/domain";
import {
  formatDisplayDate,
  getCurrentDayOfWeek,
  parseISODateLocal,
} from "@/utils/date";
import { doCohortScopesOverlap } from "@/utils/cohortFilters";
import {
  extractScheduleFilterOptions,
  slotMatchesCohortFilter,
} from "@/utils/scheduleEngine";
import { listTimetableVersions } from "@/utils/timetableVersioning";
import {
  parseTimeToMinutes,
  validateTimeRange,
} from "@/utils/timetableValidation";

function normalizeTime24(raw: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return raw.trim();
  return `${m[1]!.padStart(2, "0")}:${m[2]!}`;
}

export default function TimetableScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const { state, addManualSlot, updateSubjectDetails, deleteSlot } = useAttendance();

  const [selectedDay, setSelectedDay] = useState<DayOfWeek>(() =>
    getCurrentDayOfWeek(),
  );
  const [divisionFilter, setDivisionFilter] = useState<string>("ALL");
  const [batchFilter, setBatchFilter] = useState<string>("ALL");
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [subjectCode, setSubjectCode] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [room, setRoom] = useState("");
  const [slotType, setSlotType] = useState<SlotType>("lecture");
  const [formError, setFormError] = useState<string | null>(null);

  const [editSubjectModalOpen, setEditSubjectModalOpen] = useState(false);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editSubjectCode, setEditSubjectCode] = useState("");
  const [editSubjectName, setEditSubjectName] = useState("");
  const [editSubjectInstructor, setEditSubjectInstructor] = useState("");
  const [editSubjectError, setEditSubjectError] = useState<string | null>(null);

  const subjectMap = useMemo(
    () => new Map(state.subjects.map((s) => [s.id, s])),
    [state.subjects],
  );

  const versions = useMemo(
    () => listTimetableVersions(state.slots),
    [state.slots],
  );
  const activeVersionNumber = useMemo(() => {
    if (versions.length === 0) return null;
    if (
      selectedVersion !== null &&
      versions.some((v) => v.version === selectedVersion)
    ) {
      return selectedVersion;
    }
    return versions[0]!.version;
  }, [versions, selectedVersion]);

  const versionScopedSlots = useMemo(() => {
    if (activeVersionNumber === null || versions.length <= 1) {
      return state.slots;
    }
    return state.slots.filter(
      (s) => !s.deletedAt && (s.timetableVersion ?? 1) === activeVersionNumber,
    );
  }, [state.slots, activeVersionNumber, versions.length]);

  const filterOptions = useMemo(
    () => extractScheduleFilterOptions(versionScopedSlots),
    [versionScopedSlots],
  );

  const effectiveDivisionFilter =
    divisionFilter !== "ALL" &&
    !filterOptions.divisions.includes(divisionFilter)
      ? "ALL"
      : divisionFilter;
  const effectiveBatchFilter =
    batchFilter !== "ALL" && !filterOptions.batches.includes(batchFilter)
      ? "ALL"
      : batchFilter;

  const dayCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const slot of versionScopedSlots) {
      if (slot.deletedAt) continue;
      if (
        !slotMatchesCohortFilter(slot, {
          division: effectiveDivisionFilter,
          batch: effectiveBatchFilter,
        })
      ) {
        continue;
      }
      counts[slot.dayOfWeek] = (counts[slot.dayOfWeek] ?? 0) + 1;
    }
    return counts;
  }, [versionScopedSlots, effectiveDivisionFilter, effectiveBatchFilter]);

  const daySlots = useMemo(() => {
    return versionScopedSlots
      .filter(
        (slot) =>
          !slot.deletedAt &&
          slot.dayOfWeek === selectedDay &&
          slotMatchesCohortFilter(slot, {
            division: effectiveDivisionFilter,
            batch: effectiveBatchFilter,
          }),
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [versionScopedSlots, selectedDay, effectiveDivisionFilter, effectiveBatchFilter]);

  const dayHolidays = useMemo(
    () =>
      state.holidays
        .filter(
          (h) =>
            !h.deletedAt &&
            getCurrentDayOfWeek(parseISODateLocal(h.date)) === selectedDay,
        )
        .sort((a, b) => a.date.localeCompare(b.date)),
    [state.holidays, selectedDay],
  );

  const activeHolidaysCount = useMemo(
    () => state.holidays.filter((h) => !h.deletedAt).length,
    [state.holidays],
  );

  const openModal = () => {
    setFormError(null);
    setModalOpen(true);
  };

  const openEditSubjectModal = (subId: string) => {
    const sub = subjectMap.get(subId);
    if (!sub) return;
    setEditingSubjectId(sub.id);
    setEditSubjectCode(sub.code);
    setEditSubjectName(sub.name);
    setEditSubjectInstructor(sub.instructor ?? "");
    setEditSubjectError(null);
    setEditSubjectModalOpen(true);
  };

  const handleSaveSubjectEdit = () => {
    if (!editingSubjectId) return;
    const res = updateSubjectDetails({
      subjectId: editingSubjectId,
      code: editSubjectCode,
      name: editSubjectName,
      instructor: editSubjectInstructor,
    });
    if (!res.ok) {
      setEditSubjectError(res.error ?? "Unable to update subject.");
      return;
    }
    setEditSubjectError(null);
    setEditSubjectModalOpen(false);
  };

  const handleAddSlot = () => {
    if (!subjectName.trim() && !subjectCode.trim()) {
      setFormError("Enter a subject name or code.");
      return;
    }
    const normStart = normalizeTime24(startTime);
    const normEnd = normalizeTime24(endTime);
    const timeCheck = validateTimeRange(normStart, normEnd);
    if (!timeCheck.isValid) {
      setFormError(timeCheck.error ?? "Invalid time range.");
      return;
    }

    const targetDivision =
      effectiveDivisionFilter !== "ALL"
        ? effectiveDivisionFilter
        : state.profile?.division;
    const targetBatch =
      effectiveBatchFilter !== "ALL"
        ? effectiveBatchFilter
        : slotType === "lab"
          ? state.profile?.batch
          : undefined;
    const newStartMin = parseTimeToMinutes(normStart) ?? 0;
    const newEndMin = parseTimeToMinutes(normEnd) ?? 0;
    const conflict = versionScopedSlots.find((existing) => {
      if (existing.deletedAt || existing.dayOfWeek !== selectedDay) return false;
      if (
        !doCohortScopesOverlap(
          { division: targetDivision, batch: targetBatch },
          existing,
        )
      ) {
        return false;
      }
      const exStart = parseTimeToMinutes(existing.startTime);
      const exEnd = parseTimeToMinutes(existing.endTime);
      if (exStart === null || exEnd === null) return false;
      return newStartMin < exEnd && exStart < newEndMin;
    });

    if (conflict) {
      const conflictSub = subjectMap.get(conflict.subjectId);
      setFormError(
        `Time overlaps with ${conflictSub?.code ?? "existing slot"} (${conflict.startTime}–${conflict.endTime}).`,
      );
      return;
    }

    setFormError(null);
    addManualSlot({
      subjectCode:
        subjectCode.trim() || subjectName.trim().slice(0, 6).toUpperCase(),
      subjectName: subjectName.trim() || subjectCode.trim().toUpperCase(),
      dayOfWeek: selectedDay,
      startTime: normStart,
      endTime: normEnd,
      room: room.trim() || undefined,
      division: targetDivision,
      batch: targetBatch,
      slotType,
    });

    setSubjectCode("");
    setSubjectName("");
    setRoom("");
    setModalOpen(false);
  };

  const confirmDelete = (slotId: string, label: string) => {
    Alert.alert(
      "Remove Class Slot",
      `Delete ${label} from ${WEEKDAY_LABELS[selectedDay]}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => deleteSlot(slotId),
        },
      ],
    );
  };

  const tabBarClearance = useFloatingTabBarClearance();

  return (
    <View style={{ flex: 1, backgroundColor: p.background }}>
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: tabBarClearance }]}
      >
        <View style={styles.topActions}>
          <View style={styles.topActionCol}>
            <ActionButton
              title="Import Timetable"
              icon="calendar-outline"
              variant="secondary"
              onPress={() => router.push("/timetable-import")}
              style={styles.topActionBtn}
              textStyle={styles.topActionText}
            />
          </View>
          <View style={styles.topActionCol}>
            <ActionButton
              title="Add Slot"
              icon="add-circle"
              onPress={openModal}
              style={styles.topActionBtn}
              textStyle={styles.topActionText}
            />
          </View>
        </View>

        {/* Weekday Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.dayStrip}
        >
          {ORDERED_WEEKDAYS.map((day) => {
            const count = dayCounts[day] ?? 0;
            return (
              <Chip
                key={day}
                label={`${WEEKDAY_SHORT[day]} (${count})`}
                selected={selectedDay === day}
                onPress={() => setSelectedDay(day)}
              />
            );
          })}
        </ScrollView>

        {/* Version Tabs (shown only when >1 timetable version exists) */}
        {versions.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dayStrip}
          >
            {versions.map((ver) => {
              const rangeLabel = ver.effectiveFrom
                ? ver.effectiveTo
                  ? `${ver.effectiveFrom} → ${ver.effectiveTo}`
                  : `From ${ver.effectiveFrom}`
                : ver.effectiveTo
                  ? `Until ${ver.effectiveTo}`
                  : "Base";
              return (
                <Chip
                  key={`ver-${ver.version}`}
                  label={`v${ver.version} (${rangeLabel})`}
                  selected={activeVersionNumber === ver.version}
                  onPress={() => setSelectedVersion(ver.version)}
                />
              );
            })}
          </ScrollView>
        ) : null}

        {/* Cohort Filter Chips */}
        {filterOptions.divisions.length > 0 ||
        filterOptions.batches.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dayStrip}
          >
            {filterOptions.divisions.length > 0 ? (
              <>
                <Chip
                  label="All Divs"
                  selected={effectiveDivisionFilter === "ALL"}
                  onPress={() => setDivisionFilter("ALL")}
                />
                {filterOptions.divisions.map((div) => (
                  <Chip
                    key={`div-${div}`}
                    label={`Div ${div}`}
                    selected={effectiveDivisionFilter === div}
                    onPress={() => setDivisionFilter(div)}
                  />
                ))}
              </>
            ) : null}
            {filterOptions.batches.length > 0 ? (
              <>
                <Chip
                  label="All Batches"
                  selected={effectiveBatchFilter === "ALL"}
                  onPress={() => setBatchFilter("ALL")}
                />
                {filterOptions.batches.map((b) => (
                  <Chip
                    key={`batch-${b}`}
                    label={`Batch ${b}`}
                    selected={effectiveBatchFilter === b}
                    onPress={() => setBatchFilter(b)}
                  />
                ))}
              </>
            ) : null}
          </ScrollView>
        ) : null}

        <View style={styles.dayHeaderRow}>
          <Text style={[styles.dayHeader, { color: p.text }]}>
            {WEEKDAY_LABELS[selectedDay]} ({daySlots.length}{" "}
            {daySlots.length === 1 ? "slot" : "slots"})
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setHolidayModalOpen(true)}
            style={[
              styles.holidayChip,
              {
                backgroundColor:
                  activeHolidaysCount > 0 ? p.warningSoft : p.cardMuted,
              },
            ]}
          >
            <Ionicons
              name={activeHolidaysCount > 0 ? "sunny" : "sunny-outline"}
              size={14}
              color={activeHolidaysCount > 0 ? p.warning : p.textSecondary}
            />
            <Text
              style={[
                styles.holidayChipText,
                {
                  color: activeHolidaysCount > 0 ? p.warning : p.textSecondary,
                },
              ]}
            >
              Holidays{activeHolidaysCount > 0 ? ` (${activeHolidaysCount})` : ""}
            </Text>
          </Pressable>
        </View>

        {dayHolidays.length > 0 ? (
          <Pressable onPress={() => setHolidayModalOpen(true)}>
            <Card
              style={[
                styles.holidayBanner,
                { backgroundColor: p.warningSoft, borderColor: p.warning },
              ]}
            >
              <View style={styles.holidayBannerTop}>
                <View style={styles.holidayBannerTitleRow}>
                  <Ionicons name="sunny" size={15} color={p.warning} />
                  <Text style={[styles.holidayBannerTitle, { color: p.text }]}>
                    {WEEKDAY_LABELS[selectedDay]} Holiday
                    {dayHolidays.length > 1 ? "s" : ""}:{" "}
                    {dayHolidays.map((h) => h.title).join(", ")}
                  </Text>
                </View>
                <Badge label="NO CLASS" tone="warning" />
              </View>
              <Text style={[styles.holidayBannerSub, { color: p.textSecondary }]}>
                {dayHolidays
                  .map(
                    (h) =>
                      `${formatDisplayDate(parseISODateLocal(h.date))} (${h.date})`,
                  )
                  .join(" • ")}{" "}
                — Scheduled sessions are marked No Class. Tap to manage.
              </Text>
            </Card>
          </Pressable>
        ) : null}

        {daySlots.length === 0 ? (
          <EmptyState
            icon="calendar-outline"
            title={`No Slots on ${WEEKDAY_LABELS[selectedDay]}`}
            message="Add a class manually or import your weekly timetable to get started."
            actionTitle="Add Slot"
            onAction={openModal}
          />
        ) : (
          <View style={{ gap: 10 }}>
            {daySlots.map((slot) => {
              const subject = subjectMap.get(slot.subjectId);
              const accent = subject?.color ?? p.primary;
              return (
                <Card key={slot.id} style={styles.slotCard}>
                  <View style={styles.slotBody}>
                    <View style={styles.slotTop}>
                      <Pressable
                        style={{ flex: 1 }}
                        onPress={() =>
                          router.push({
                            pathname: "/subject/[id]",
                            params: { id: slot.subjectId },
                          })
                        }
                      >
                        <View style={styles.codeRow}>
                          <Text style={[styles.code, { color: accent }]}>
                            {subject?.code ?? "SUB"}
                          </Text>
                          <Badge
                            label={
                              slot.slotType === "lab"
                                ? "Practical"
                                : slot.slotType === "tutorial"
                                  ? "Tutorial"
                                  : slot.slotType === "activity"
                                    ? "Activity"
                                    : "Theory"
                            }
                            tone={
                              slot.slotType === "lab" ? "primary" : "neutral"
                            }
                          />
                        </View>
                        <Text style={[styles.subName, { color: p.text }]}>
                          {subject?.name ?? "Subject"}
                        </Text>
                      </Pressable>

                      <View style={styles.slotActions}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => openEditSubjectModal(slot.subjectId)}
                          hitSlop={10}
                        >
                          <Ionicons
                            name="create-outline"
                            size={18}
                            color={p.primary}
                          />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            confirmDelete(
                              slot.id,
                              subject?.name ?? subject?.code ?? "slot",
                            )
                          }
                          hitSlop={10}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={18}
                            color={p.danger}
                          />
                        </Pressable>
                      </View>
                    </View>

                    <View style={styles.metaRow}>
                      <View style={styles.metaItem}>
                        <Ionicons
                          name="time-outline"
                          size={14}
                          color={p.textMuted}
                        />
                        <Text
                          style={[styles.metaText, { color: p.textSecondary }]}
                        >
                          {slot.startTime} – {slot.endTime}
                        </Text>
                      </View>
                      {slot.room ? (
                        <View style={styles.metaItem}>
                          <Ionicons
                            name="location-outline"
                            size={14}
                            color={p.textMuted}
                          />
                          <Text
                            style={[
                              styles.metaText,
                              { color: p.textSecondary },
                            ]}
                          >
                            {slot.room}
                          </Text>
                        </View>
                      ) : null}
                      {slot.batch ? (
                        <Text style={[styles.metaText, { color: p.textMuted }]}>
                          Batch {slot.batch}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </Card>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Add Slot Modal */}
      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: p.card, borderColor: p.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: p.text }]}>
                Add Slot • {WEEKDAY_LABELS[selectedDay]}
              </Text>
              <Pressable onPress={() => setModalOpen(false)}>
                <Ionicons name="close" size={22} color={p.textMuted} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={{ gap: 10 }}
              keyboardShouldPersistTaps="handled"
            >
              <TextInput
                value={subjectCode}
                onChangeText={setSubjectCode}
                placeholder="Subject Code (e.g. CS301)"
                placeholderTextColor={p.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: p.cardMuted,
                    borderColor: p.border,
                    color: p.text,
                  },
                ]}
              />
              <TextInput
                value={subjectName}
                onChangeText={setSubjectName}
                placeholder="Subject Name (e.g. Operating Systems)"
                placeholderTextColor={p.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: p.cardMuted,
                    borderColor: p.border,
                    color: p.text,
                  },
                ]}
              />
              <View style={styles.twoCol}>
                <TextInput
                  value={startTime}
                  onChangeText={setStartTime}
                  placeholder="Start (HH:mm)"
                  placeholderTextColor={p.textMuted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
                <TextInput
                  value={endTime}
                  onChangeText={setEndTime}
                  placeholder="End (HH:mm)"
                  placeholderTextColor={p.textMuted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
              </View>
              <TextInput
                value={room}
                onChangeText={setRoom}
                placeholder="Room / Lab (optional)"
                placeholderTextColor={p.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: p.cardMuted,
                    borderColor: p.border,
                    color: p.text,
                  },
                ]}
              />

              <View style={styles.typeRow}>
                {(["lecture", "lab", "tutorial", "activity"] as const).map((t) => (
                  <Chip
                    key={t}
                    label={
                      t === "lecture"
                        ? "Theory"
                        : t === "lab"
                          ? "Lab"
                          : t === "tutorial"
                            ? "Tutorial"
                            : "Activity"
                    }
                    selected={slotType === t}
                    onPress={() => setSlotType(t)}
                  />
                ))}
              </View>

              {formError ? (
                <Text
                  style={{ color: p.danger, fontSize: 12, fontWeight: "600" }}
                >
                  {formError}
                </Text>
              ) : null}

              <ActionButton
                title="Save Slot"
                icon="checkmark"
                onPress={handleAddSlot}
              />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <HolidayModal
        visible={holidayModalOpen}
        onClose={() => setHolidayModalOpen(false)}
      />

      <Modal
        visible={editSubjectModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setEditSubjectModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: p.card, borderColor: p.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: p.text }]}>
                Edit Subject
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setEditSubjectModalOpen(false)}
                hitSlop={10}
              >
                <Ionicons name="close" size={22} color={p.textMuted} />
              </Pressable>
            </View>

            <View style={{ gap: 10 }}>
              <TextInput
                value={editSubjectCode}
                onChangeText={(v) => {
                  setEditSubjectCode(v.toUpperCase());
                  setEditSubjectError(null);
                }}
                placeholder="Subject Code (e.g. CS501)"
                placeholderTextColor={p.textMuted}
                autoCapitalize="characters"
                style={[
                  styles.input,
                  {
                    backgroundColor: p.cardMuted,
                    borderColor: p.border,
                    color: p.text,
                  },
                ]}
              />

              <TextInput
                value={editSubjectName}
                onChangeText={(v) => {
                  setEditSubjectName(v);
                  setEditSubjectError(null);
                }}
                placeholder="Subject Name"
                placeholderTextColor={p.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: p.cardMuted,
                    borderColor: p.border,
                    color: p.text,
                  },
                ]}
              />

              <TextInput
                value={editSubjectInstructor}
                onChangeText={setEditSubjectInstructor}
                placeholder="Faculty / Instructor (Optional)"
                placeholderTextColor={p.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: p.cardMuted,
                    borderColor: p.border,
                    color: p.text,
                  },
                ]}
              />

              {editSubjectError ? (
                <Text
                  style={{ color: p.danger, fontSize: 12, fontWeight: "700" }}
                >
                  {editSubjectError}
                </Text>
              ) : null}

              <View style={styles.twoCol}>
                <ActionButton
                  title="Cancel"
                  variant="outline"
                  onPress={() => setEditSubjectModalOpen(false)}
                  style={{ flex: 0.7 }}
                />
                <ActionButton
                  title="Save Changes"
                  icon="checkmark"
                  onPress={handleSaveSubjectEdit}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 112 },
  topActions: { flexDirection: "row", alignItems: "stretch", gap: 10 },
  topActionCol: { flex: 1 },
  topActionBtn: { flex: 1, minHeight: 48, paddingHorizontal: 10, gap: 6 },
  topActionText: { fontSize: 13, lineHeight: 17 },
  dayStrip: { flexDirection: "row", gap: 8, paddingVertical: 2 },
  dayHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
    gap: 8,
  },
  dayHeader: { fontSize: 16, fontWeight: "800" },
  holidayChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  holidayChipText: { fontSize: 12, fontWeight: "700" },
  holidayBanner: { gap: 4, padding: 12 },
  holidayBannerTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  holidayBannerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  holidayBannerTitle: { fontSize: 13, fontWeight: "800", flex: 1 },
  holidayBannerSub: { fontSize: 12, lineHeight: 17 },
  slotCard: { padding: 0, overflow: "hidden" },
  slotBody: { padding: 14, gap: 8 },
  slotTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
  },
  slotActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  codeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 3,
  },
  code: { fontSize: 12, fontWeight: "800" },
  subName: { fontSize: 15, fontWeight: "700" },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 12, fontWeight: "500" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 20,
    paddingBottom: 32,
    gap: 14,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  modalTitle: { fontSize: 18, fontWeight: "800" },
  input: {
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  twoCol: { flexDirection: "row", gap: 10 },
  typeRow: { flexDirection: "row", gap: 8 },
});
