import { Ionicons } from "@expo/vector-icons";
import React, { useEffect } from "react";
import { Pressable, StyleSheet } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { useAppPalette, useThemeMode } from "@/constants/palette";
import { useAttendanceActions } from "@/context/AttendanceContext";

export function ThemeToggleButton() {
  const palette = useAppPalette();
  const resolvedTheme = useThemeMode();
  const { setThemePreference } = useAttendanceActions();
  const progress = useSharedValue(resolvedTheme === "dark" ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(resolvedTheme === "dark" ? 1 : 0, {
      duration: 240,
    });
  }, [progress, resolvedTheme]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${progress.value * 180}deg` },
      { scale: 0.92 + progress.value * 0.08 },
    ],
  }));

  const nextTheme = resolvedTheme === "dark" ? "light" : "dark";
  const isDark = resolvedTheme === "dark";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Switch to ${nextTheme} mode`}
      accessibilityHint="Changes the app appearance and saves your choice on this device"
      onPress={() => setThemePreference(nextTheme)}
      hitSlop={8}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: palette.cardMuted,
          borderColor: palette.border,
          opacity: pressed ? 0.78 : 1,
        },
      ]}
    >
      <Animated.View style={iconStyle}>
        <Ionicons
          name={isDark ? "sunny-outline" : "moon-outline"}
          size={19}
          color={palette.primary}
        />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    marginRight: 10,
  },
});
