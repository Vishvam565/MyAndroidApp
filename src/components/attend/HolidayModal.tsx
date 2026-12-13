import { Ionicons } from "@expo/vector-icons";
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

import { ActionButton, Badge, Card } from "@/components/attend/UiPrimitives";
import { useAppPalette } from "@/constants/palette";
import { useAttendance } from "@/context/AttendanceContext";
import type { AcademicHoliday, ISODateString } from "@/types/domain";
import {
  formatDisplayDate,
  getTodayISODate,
  parseISODateLocal,
  shiftISODate,
} from "@/utils/date";
import {
  DEFAULT_HOLIDAY_TITLE,
  isValidIsoDateString,
} from "@/utils/holidayEngine";

export function confirmHolidayAction(params: {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}) {
  if (Platform.OS === "web" && typeof window !== "undefined" && typeof window.confirm === "function") {
    if (window.confirm(`${params.title}\n\n${params.message}`)) {
      params.onConfirm();
    }
    return;
  }

  Alert.alert(params.title, params.message, [
    { text: "Cancel", style: "cancel" },
    {
      text: params.confirmLabel,
      style: params.destructive ? "destructive" : "default",
      onPress: params.onConfirm,
    },
  ]);
}

export function HolidayModal({
  visible,
  initialDateISO,
  onClose,
}: {
  visible: boolean;
  initialDateISO?: ISODateString;
  onClose: () => void;
}) {
  const todayISO = getTodayISODate();
  const startDate = initialDateISO || todayISO;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      {visible ? (
        <HolidayModalContent
          key={startDate}
          startDate={startDate}
          todayISO={todayISO}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
}

function HolidayModalContent({
  startDate,
  todayISO,
  onClose,
}: {
  startDate: ISODateString;
  todayISO: ISODateString;
  onClose: () => void;
}) {
  const p = useAppPalette();
  const {
    state,
    previewHoliday,
    markHoliday,
    editHoliday,
    removeHoliday,
  } = useAttendance();

  const initialExisting = state.holidays.find(
    (h) => !h.deletedAt && h.date === startDate,
  );
  const [dateInput, setDateInput] = useState<string>(startDate);
  const [titleInput, setTitleInput] = useState<string>(
    initialExisting?.title ?? DEFAULT_HOLIDAY_TITLE,
  );
  const [editingHolidayId, setEditingHolidayId] = useState<string | null>(
    initialExisting?.id ?? null,
  );
  const [errorText, setErrorText] = useState<string | null>(null);

  const validDate = isValidIsoDateString(dateInput.trim())
    ? dateInput.trim()
    : null;

  const impact = useMemo(
    () => (validDate ? previewHoliday(validDate) : null),
    [previewHoliday, validDate],
  );

  const sortedHolidays = useMemo(
    () =>
      state.holidays
        .filter((h) => !h.deletedAt)
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date)),
    [state.holidays],
  );

  const semesterNameMap = useMemo(
    () => new Map(state.semesters.map((s) => [s.id, s.name])),
    [state.semesters],
  );

  const handleShiftDate = (delta: number) => {
    const base = validDate ?? todayISO;
    const shifted = shiftISODate(base, delta);
    setDateInput(shifted);
    setErrorText(null);
  };

  const handleApplyHoliday = () => {
    const trimmedDate = dateInput.trim();
    if (!isValidIsoDateString(trimmedDate)) {
      setErrorText("Enter a valid date in YYYY-MM-DD format (e.g. 2026-12-14).");
      return;
    }
    const cleanTitle = titleInput.trim() || DEFAULT_HOLIDAY_TITLE;
    const preview = previewHoliday(trimmedDate);
    const priorNotice =
      preview.existingMarkedSessions.length > 0
        ? `\n\nNote: ${preview.existingMarkedSessions.length} class(es) already have Present/Absent recorded on this date. Their prior records will be backed up and safely restored if you cancel this holiday.`
        : "";

    if (editingHolidayId) {
      confirmHolidayAction({
        title: "Save Holiday Changes?",
        message: `Update "${cleanTitle}" for ${trimmedDate}? Scheduled theory (${preview.theoryCount}) and practical/lab (${preview.practicalCount}) classes on this date will be marked No Class.${priorNotice}`,
        confirmLabel: "Save Holiday",
        onConfirm: () => {
          editHoliday(editingHolidayId, {
            dateISO: trimmedDate,
            title: cleanTitle,
          });
          setEditingHolidayId(null);
          setErrorText(null);
        },
      });
      return;
    }

    confirmHolidayAction({
      title: "Mark Holiday",
      message: `Mark this date as a holiday? All scheduled theory and practical classes for this date will be marked No Class.${priorNotice}`,
      confirmLabel: "Mark Holiday",
      onConfirm: () => {
        markHoliday(trimmedDate, cleanTitle);
        setErrorText(null);
      },
    });
  };

  const handleRemove = (holiday: AcademicHoliday) => {
    confirmHolidayAction({
      title: "Remove Holiday",
      message: `Cancel "${holiday.title}" on ${holiday.date} and restore scheduled sessions? Previously recorded Present/Absent attendance will be preserved.`,
      confirmLabel: "Remove Holiday",
      destructive: true,
      onConfirm: () => {
        removeHoliday(holiday.id);
        if (editingHolidayId === holiday.id) {
          setEditingHolidayId(null);
          setTitleInput(DEFAULT_HOLIDAY_TITLE);
        }
      },
    });
  };

  const startEditing = (holiday: AcademicHoliday) => {
    setEditingHolidayId(holiday.id);
    setDateInput(holiday.date);
    setTitleInput(holiday.title);
    setErrorText(null);
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.backdrop}
    >
      <View
        style={[
          styles.sheet,
          { backgroundColor: p.card, borderColor: p.border },
        ]}
      >
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: p.text }]}>
                Holidays &amp; No Class Days
              </Text>
              <Text style={[styles.subtitle, { color: p.textSecondary }]}>
                Automatically marks all scheduled theory and practical/lab sessions as No Class.
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close holiday manager"
              onPress={onClose}
              hitSlop={8}
            >
              <Ionicons name="close" size={22} color={p.textMuted} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={{ gap: 12, paddingBottom: 12 }}
            keyboardShouldPersistTaps="handled"
          >
            {/* Date + Title Input */}
            <Card style={{ gap: 10 }}>
              <View style={styles.formHeaderRow}>
                <Text style={[styles.sectionLabel, { color: p.text }]}>
                  {editingHolidayId ? "Edit Holiday" : "Mark a Date as Holiday"}
                </Text>
                {editingHolidayId ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setEditingHolidayId(null);
                      setTitleInput(DEFAULT_HOLIDAY_TITLE);
                      setErrorText(null);
                    }}
                  >
                    <Text style={[styles.linkText, { color: p.primary }]}>
                      Cancel Edit
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.quickDateRow}>
                {[
                  { label: "Yesterday", iso: shiftISODate(todayISO, -1) },
                  { label: "Today", iso: todayISO },
                  { label: "Tomorrow", iso: shiftISODate(todayISO, 1) },
                ].map((opt) => {
                  const selected = dateInput.trim() === opt.iso;
                  return (
                    <Pressable
                      key={opt.label}
                      onPress={() => {
                        setDateInput(opt.iso);
                        setErrorText(null);
                      }}
                      style={[
                        styles.quickChip,
                        {
                          backgroundColor: selected ? p.primarySoft : p.cardMuted,
                          borderColor: selected ? p.primary : p.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.quickChipText,
                          { color: selected ? p.primary : p.textSecondary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.dateInputRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous day"
                  onPress={() => handleShiftDate(-1)}
                  style={[styles.stepBtn, { backgroundColor: p.cardMuted, borderColor: p.border }]}
                >
                  <Ionicons name="chevron-back" size={18} color={p.text} />
                </Pressable>
                <TextInput
                  value={dateInput}
                  onChangeText={(val) => {
                    setDateInput(val);
                    setErrorText(null);
                  }}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={p.textMuted}
                  autoCapitalize="none"
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      color: p.text,
                      borderColor: p.border,
                      backgroundColor: p.background,
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next day"
                  onPress={() => handleShiftDate(1)}
                  style={[styles.stepBtn, { backgroundColor: p.cardMuted, borderColor: p.border }]}
                >
                  <Ionicons name="chevron-forward" size={18} color={p.text} />
                </Pressable>
              </View>

              <TextInput
                value={titleInput}
                onChangeText={setTitleInput}
                placeholder="Holiday Title (e.g. Diwali, Republic Day)"
                placeholderTextColor={p.textMuted}
                style={[
                  styles.input,
                  {
                    color: p.text,
                    borderColor: p.border,
                    backgroundColor: p.background,
                  },
                ]}
              />

              {impact ? (
                <View
                  style={[
                    styles.previewBox,
                    { backgroundColor: p.cardMuted, borderColor: p.border },
                  ]}
                >
                  <Text style={[styles.previewTitle, { color: p.text }]}>
                    {formatDisplayDate(parseISODateLocal(impact.dateISO))} •{" "}
                    {impact.targetSemester.name}
                  </Text>
                  <Text style={[styles.previewSub, { color: p.textSecondary }]}>
                    {impact.scheduledSessions.length === 0
                      ? "No scheduled classes for your division/batch on this date. Holiday will still be saved."
                      : `Will mark ${impact.scheduledSessions.length} session(s) as NO CLASS (${impact.theoryCount} Theory, ${impact.practicalCount} Practical/Lab).`}
                  </Text>
                  {impact.existingMarkedSessions.length > 0 ? (
                    <Text style={[styles.previewWarn, { color: p.warning }]}>
                      {impact.existingMarkedSessions.length} session(s) already marked Present/Absent — prior attendance will be backed up safely.
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {errorText ? (
                <Text style={[styles.errorText, { color: p.danger }]}>
                  {errorText}
                </Text>
              ) : null}

              <ActionButton
                title={editingHolidayId ? "Save Holiday" : "Mark Holiday"}
                icon="sunny-outline"
                onPress={handleApplyHoliday}
              />
            </Card>

            {/* Existing Holidays */}
            <Text style={[styles.sectionLabel, { color: p.text, marginTop: 4 }]}>
              Marked Holidays ({sortedHolidays.length})
            </Text>

            {sortedHolidays.length === 0 ? (
              <Card>
                <Text style={[styles.emptyText, { color: p.textSecondary }]}>
                  No holidays marked yet. Choose any past or future date above to mark all scheduled theory and practical/lab classes as No Class.
                </Text>
              </Card>
            ) : (
              sortedHolidays.map((hol) => {
                const semName = semesterNameMap.get(hol.semesterId);
                return (
                  <Card key={hol.id} style={styles.holidayRowCard}>
                    <View style={styles.holidayRowTop}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={styles.holidayTitleRow}>
                          <Ionicons name="sunny" size={15} color={p.warning} />
                          <Text style={[styles.holidayTitle, { color: p.text }]}>
                            {hol.title}
                          </Text>
                        </View>
                        <Text style={[styles.holidayMeta, { color: p.textSecondary }]}>
                          {formatDisplayDate(parseISODateLocal(hol.date))} ({hol.date})
                          {semName ? ` • ${semName}` : ""}
                        </Text>
                      </View>
                      <Badge label="HOLIDAY" tone="warning" />
                    </View>
                    <View style={styles.holidayActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => startEditing(hol)}
                        style={[
                          styles.inlineBtn,
                          { borderColor: p.border, backgroundColor: p.cardMuted },
                        ]}
                      >
                        <Ionicons name="create-outline" size={14} color={p.primary} />
                        <Text style={[styles.inlineBtnText, { color: p.primary }]}>
                          Edit
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => handleRemove(hol)}
                        style={[
                          styles.inlineBtn,
                          { borderColor: p.border, backgroundColor: p.dangerSoft },
                        ]}
                      >
                        <Ionicons name="trash-outline" size={14} color={p.danger} />
                        <Text style={[styles.inlineBtnText, { color: p.danger }]}>
                          Remove
                        </Text>
                      </Pressable>
                    </View>
                  </Card>
                );
              })
            )}
          </ScrollView>
        </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    maxHeight: "88%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  title: { fontSize: 18, fontWeight: "800" },
  subtitle: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  formHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionLabel: { fontSize: 14, fontWeight: "800" },
  linkText: { fontSize: 12, fontWeight: "700" },
  quickDateRow: { flexDirection: "row", gap: 8 },
  quickChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickChipText: { fontSize: 12, fontWeight: "700" },
  dateInputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepBtn: {
    width: 38,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    fontWeight: "600",
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  previewTitle: { fontSize: 12, fontWeight: "800" },
  previewSub: { fontSize: 12, lineHeight: 17 },
  previewWarn: { fontSize: 12, fontWeight: "700", lineHeight: 17 },
  errorText: { fontSize: 12, fontWeight: "700" },
  emptyText: { fontSize: 13, lineHeight: 19 },
  holidayRowCard: { gap: 8, padding: 12 },
  holidayRowTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  holidayTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  holidayTitle: { fontSize: 14, fontWeight: "800" },
  holidayMeta: { fontSize: 12 },
  holidayActions: { flexDirection: "row", gap: 8 },
  inlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  inlineBtnText: { fontSize: 12, fontWeight: "700" },
});
