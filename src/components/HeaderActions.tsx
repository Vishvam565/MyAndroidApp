import { Ionicons } from "@expo/vector-icons";
import { usePathname, useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ThemeToggleButton } from "@/components/ThemeToggleButton";
import { useAppPalette } from "@/constants/palette";
import { useAttendanceNotifications } from "@/context/AttendanceContext";

export function HeaderActions() {
  const palette = useAppPalette();
  const router = useRouter();
  const pathname = usePathname();
  const { unreadNotificationCount } = useAttendanceNotifications();

  const badgeText =
    unreadNotificationCount > 99 ? "99+" : String(unreadNotificationCount);

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open attendance PDF"
        hitSlop={8}
        onPress={() => {
          if (pathname !== "/pdf-report") {
            router.push("/pdf-report");
          }
        }}
        style={({ pressed }) => [
          styles.iconButton,
          {
            backgroundColor: palette.cardMuted,
            borderColor: palette.border,
            opacity: pressed ? 0.78 : 1,
          },
        ]}
      >
        <Ionicons
          name="document-text-outline"
          size={19}
          color={palette.primary}
        />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          unreadNotificationCount > 0
            ? `Open notifications, ${unreadNotificationCount} unread`
            : "Open notifications"
        }
        hitSlop={8}
        onPress={() => router.push("/notifications")}
        style={({ pressed }) => [
          styles.iconButton,
          {
            backgroundColor: palette.cardMuted,
            borderColor: palette.border,
            opacity: pressed ? 0.78 : 1,
          },
        ]}
      >
        <Ionicons
          name={
            unreadNotificationCount > 0
              ? "notifications"
              : "notifications-outline"
          }
          size={19}
          color={palette.primary}
        />
        {unreadNotificationCount > 0 ? (
          <View
            style={[
              styles.badge,
              {
                backgroundColor: palette.danger,
                borderColor: palette.background,
              },
            ]}
          >
            <Text style={styles.badgeText}>{badgeText}</Text>
          </View>
        ) : null}
      </Pressable>

      <ThemeToggleButton />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    position: "relative",
  },
  badge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
  },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
    lineHeight: 12,
  },
});
