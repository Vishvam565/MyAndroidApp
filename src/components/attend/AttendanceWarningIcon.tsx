import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View } from "react-native";

import { useAppPalette } from "@/constants/palette";

export type AttendanceWarningSeverity =
  | "safe"
  | "approaching"
  | "below-target"
  | "unavailable";

export const APPROACHING_THRESHOLD_BUFFER = 5;

export function classifyAttendanceWarningSeverity(params: {
  percentage: number;
  threshold: number;
  hasEligibleSessions: boolean;
}): AttendanceWarningSeverity {
  if (!params.hasEligibleSessions || !Number.isFinite(params.percentage)) {
    return "unavailable";
  }
  if (params.percentage < params.threshold) {
    return "below-target";
  }
  if (params.percentage < params.threshold + APPROACHING_THRESHOLD_BUFFER) {
    return "approaching";
  }
  return "safe";
}

export function AttendanceWarningIcon({
  severity,
  size = 18,
}: {
  severity: AttendanceWarningSeverity;
  size?: number;
}) {
  const p = useAppPalette();

  const config: Record<
    AttendanceWarningSeverity,
    {
      name: keyof typeof Ionicons.glyphMap;
      color: string;
      bg: string;
    }
  > = {
    safe: {
      name: "checkmark-circle",
      color: p.success,
      bg: p.successSoft,
    },
    approaching: {
      name: "warning",
      color: p.warning,
      bg: p.warningSoft,
    },
    "below-target": {
      name: "alert-circle",
      color: p.danger,
      bg: p.dangerSoft,
    },
    unavailable: {
      name: "information-circle",
      color: p.textMuted,
      bg: p.cardMuted,
    },
  };

  const entry = config[severity];

  return (
    <View style={[styles.wrap, { backgroundColor: entry.bg }]}>
      <Ionicons name={entry.name} size={size} color={entry.color} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
});
