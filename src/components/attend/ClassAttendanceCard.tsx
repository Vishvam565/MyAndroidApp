import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Badge, Card } from "@/components/attend/UiPrimitives";
import { useAppPalette } from "@/constants/palette";
import type { AttendanceStatus } from "@/types/domain";
import type { DailyClassItem } from "@/utils/scheduleEngine";

export const ClassAttendanceCard = React.memo(function ClassAttendanceCard({
  item,
  currentStatus,
  isHoliday = false,
  onMark,
  onMarkItem,
  onPressSubject,
  onPressSubjectId,
}: {
  item: DailyClassItem;
  currentStatus: AttendanceStatus;
  isHoliday?: boolean;
  onMark?: (status: AttendanceStatus) => void;
  onMarkItem?: (item: DailyClassItem, status: AttendanceStatus) => void;
  onPressSubject?: () => void;
  onPressSubjectId?: (subjectId: string) => void;
}) {
  const p = useAppPalette();

  const handleMarkStatus = (nextStatus: AttendanceStatus) => {
    if (onMarkItem) {
      onMarkItem(item, nextStatus);
    } else {
      onMark?.(nextStatus);
    }
  };

  const statusTone =
    currentStatus === "PRESENT"
      ? "success"
      : currentStatus === "ABSENT"
        ? "danger"
        : currentStatus === "CANCELLED"
          ? "warning"
          : item.status === "current"
            ? "primary"
            : item.status === "upcoming"
              ? "neutral"
              : "warning";

  const statusLabel =
    currentStatus === "PRESENT"
      ? "Present"
      : currentStatus === "ABSENT"
        ? "Absent"
        : currentStatus === "CANCELLED"
          ? isHoliday
            ? "NO CLASS"
            : "Cancelled"
          : item.status === "current"
            ? `Live • ${item.minutesRemaining ?? 0}m left`
            : item.status === "upcoming"
              ? item.minutesUntilStart !== undefined
                ? `In ${item.minutesUntilStart}m`
                : "Upcoming"
              : "Pending";

  return (
    <Card style={styles.card}>
      <View style={styles.body}>
        <View style={styles.topRow}>
          <Pressable
            onPress={() =>
              onPressSubject
                ? onPressSubject()
                : onPressSubjectId?.(item.subjectId)
            }
            style={{ flex: 1 }}
          >
            <View style={styles.titleRow}>
              {item.subjectCode ? (
                <Text style={[styles.code, { color: item.accentColor }]}>
                  {item.subjectCode}
                </Text>
              ) : null}
              <Badge
                label={
                  item.slotType === "lab"
                    ? "Lab"
                    : item.slotType === "tutorial"
                      ? "Tut"
                      : item.slotType === "activity"
                        ? "Activity"
                        : "Theory"
                }
                tone={item.isPractical ? "primary" : "neutral"}
              />
            </View>
            <Text
              style={[styles.subjectName, { color: p.text }]}
              numberOfLines={1}
            >
              {item.subjectName}
            </Text>
          </Pressable>
          <Badge label={statusLabel} tone={statusTone} />
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Ionicons name="time-outline" size={14} color={p.textMuted} />
            <Text style={[styles.metaText, { color: p.textSecondary }]}>
              {item.startTime} – {item.endTime}
            </Text>
          </View>
          {item.room ? (
            <View style={styles.metaItem}>
              <Ionicons name="location-outline" size={14} color={p.textMuted} />
              <Text style={[styles.metaText, { color: p.textSecondary }]}>
                {item.room}
              </Text>
            </View>
          ) : null}
          {item.batch ? (
            <Text style={[styles.metaText, { color: p.textMuted }]}>
              Batch {item.batch}
            </Text>
          ) : null}
        </View>

        <View style={styles.actionsRow}>
          <MarkButton
            label="Present"
            icon="checkmark-circle"
            active={currentStatus === "PRESENT"}
            activeColor={p.success}
            activeBg={p.successSoft}
            onPress={() =>
              handleMarkStatus(
                currentStatus === "PRESENT" ? "NOT_MARKED" : "PRESENT",
              )
            }
          />
          <MarkButton
            label="Absent"
            icon="close-circle"
            active={currentStatus === "ABSENT"}
            activeColor={p.danger}
            activeBg={p.dangerSoft}
            onPress={() =>
              handleMarkStatus(
                currentStatus === "ABSENT" ? "NOT_MARKED" : "ABSENT",
              )
            }
          />
          <MarkButton
            label="No Class"
            icon="ban"
            active={currentStatus === "CANCELLED"}
            activeColor={p.warning}
            activeBg={p.warningSoft}
            onPress={() =>
              handleMarkStatus(
                currentStatus === "CANCELLED" ? "NOT_MARKED" : "CANCELLED",
              )
            }
          />
        </View>
      </View>
    </Card>
  );
});

function MarkButton({
  label,
  icon,
  active,
  activeColor,
  activeBg,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  activeColor: string;
  activeBg: string;
  onPress: () => void;
}) {
  const p = useAppPalette();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.markBtn,
        {
          backgroundColor: active ? activeBg : p.cardMuted,
          borderColor: active ? activeColor : p.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Ionicons
        name={icon}
        size={15}
        color={active ? activeColor : p.textSecondary}
      />
      <Text
        style={[
          styles.markBtnText,
          { color: active ? activeColor : p.textSecondary },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 0,
    overflow: "hidden",
  },
  body: {
    padding: 14,
    gap: 10,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 2,
  },
  code: {
    fontSize: 12,
    fontWeight: "800",
  },
  subjectName: {
    fontSize: 16,
    fontWeight: "700",
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  metaText: {
    fontSize: 12,
    fontWeight: "500",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
  markBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  markBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
});
