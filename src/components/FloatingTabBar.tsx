import { Ionicons } from "@expo/vector-icons";
import type { Tabs } from "expo-router";
import React, { useEffect } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { useAppPalette } from "@/constants/palette";

type FloatingTabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>["tabBar"]>
>[0];

type IoniconName = keyof typeof Ionicons.glyphMap;

const TAB_ICONS: Record<
  string,
  { active: IoniconName; inactive: IoniconName }
> = {
  index: { active: "home", inactive: "home-outline" },
  attendance: {
    active: "checkmark-circle",
    inactive: "checkmark-circle-outline",
  },
  timetable: { active: "calendar", inactive: "calendar-outline" },
  reports: { active: "bar-chart", inactive: "bar-chart-outline" },
  profile: { active: "person", inactive: "person-outline" },
};

const TIMING_CONFIG = {
  duration: 140,
  easing: Easing.out(Easing.cubic),
} as const;

interface TabItemProps {
  routeName: string;
  label: string;
  isFocused: boolean;
  activeColor: string;
  inactiveColor: string;
  wellColor: string;
  itemSize: number;
  onPress: () => void;
  onLongPress: () => void;
  accessibilityLabel?: string;
  testID?: string;
}

function FloatingTabItem({
  routeName,
  label,
  isFocused,
  activeColor,
  inactiveColor,
  wellColor,
  itemSize,
  onPress,
  onLongPress,
  accessibilityLabel,
  testID,
}: TabItemProps) {
  const pressScale = useSharedValue(1);
  const focusProgress = useSharedValue(isFocused ? 1 : 0);

  useEffect(() => {
    focusProgress.value = withTiming(isFocused ? 1 : 0, TIMING_CONFIG);
  }, [isFocused, focusProgress]);

  const iconSet = TAB_ICONS[routeName] ?? {
    active: "ellipse-outline",
    inactive: "ellipse-outline",
  };

  const containerAnimatedStyle = useAnimatedStyle(() => {
    const scale = pressScale.value;
    return {
      transform: [{ scale }],
    };
  });

  const wellAnimatedStyle = useAnimatedStyle(() => {
    const bgColor = interpolateColor(
      focusProgress.value,
      [0, 1],
      [wellColor, "rgba(255, 255, 255, 0)"],
    );
    return {
      backgroundColor: bgColor,
    };
  });

  const iconAnimatedStyle = useAnimatedStyle(() => ({
    opacity: 0.85 + focusProgress.value * 0.15,
  }));

  const iconColor = isFocused ? activeColor : inactiveColor;

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={isFocused ? { selected: true } : {}}
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => {
        pressScale.set(
          withTiming(0.94, { duration: 150, easing: Easing.out(Easing.cubic) }),
        );
      }}
      onPressOut={() => {
        pressScale.set(withTiming(1, TIMING_CONFIG));
      }}
      hitSlop={4}
      style={[styles.tabPressable, { width: itemSize, height: itemSize }]}
    >
      <Animated.View
        style={[
          styles.tabWell,
          {
            width: itemSize,
            height: itemSize,
            borderRadius: itemSize / 2,
          },
          wellAnimatedStyle,
          containerAnimatedStyle,
        ]}
      >
        <Animated.View style={iconAnimatedStyle}>
          <Ionicons
            name={isFocused ? iconSet.active : iconSet.inactive}
            size={19}
            color={iconColor}
          />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

export function FloatingTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
}: FloatingTabBarProps) {
  const palette = useAppPalette();
  const { width: windowWidth } = useWindowDimensions();

  const tabCount = state.routes.length;
  const maxAllowedWidth = Math.min(windowWidth - 28, 380);
  const horizontalPadding = 8;
  const rawItemSize = Math.floor(
    (maxAllowedWidth - horizontalPadding * 2 - (tabCount - 1) * 10) / tabCount,
  );
  const itemSize = Math.max(46, Math.min(54, rawItemSize));
  const itemGap = Math.max(
    6,
    Math.min(
      12,
      Math.floor(
        (maxAllowedWidth - horizontalPadding * 2 - itemSize * tabCount) /
          Math.max(1, tabCount - 1),
      ),
    ),
  );

  const activeIndex = useSharedValue(state.index);

  useEffect(() => {
    activeIndex.value = withTiming(state.index, TIMING_CONFIG);
  }, [state.index, activeIndex]);

  const indicatorAnimatedStyle = useAnimatedStyle(() => {
    const translateX = activeIndex.value * (itemSize + itemGap);
    return {
      transform: [{ translateX }],
    };
  });

  const bottomOffset = Math.max(insets?.bottom ?? 0, 12) + 8;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { bottom: bottomOffset }]}
    >
      <View
        style={[
          styles.capsule,
          {
            padding: horizontalPadding,
            backgroundColor: palette.tabBar,
            borderColor: palette.border,
            shadowColor: palette.mode === "dark" ? palette.primary : "#000000",
            shadowOpacity: palette.mode === "dark" ? 0.18 : 0.08,
          },
        ]}
      >
        <View style={[styles.row, { gap: itemGap }]}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.activeIndicator,
              {
                width: itemSize,
                height: itemSize,
                borderRadius: itemSize / 2,
                backgroundColor: palette.primary,
                shadowOpacity: 0,
                elevation: 0,
              },
              indicatorAnimatedStyle,
            ]}
          />

          {state.routes.map((route, index) => {
            const descriptor = descriptors[route.key];
            if (!descriptor) return null;
            const { options } = descriptor;
            const label =
              typeof options.tabBarLabel === "string"
                ? options.tabBarLabel
                : typeof options.title === "string"
                  ? options.title
                  : route.name;

            const isFocused = state.index === index;

            const onPress = () => {
              const event = emitter.emit({
                type: "tabPress",
                target: route.key,
                canPreventDefault: true,
              });

              if (!isFocused && !event.defaultPrevented) {
                navigateToTab(route.key);
              }
            };

            const onLongPress = () => {
              emitter.emit({
                type: "tabLongPress",
                target: route.key,
              });
            };

            return (
              <FloatingTabItem
                key={route.key}
                routeName={route.name}
                label={label}
                isFocused={isFocused}
                activeColor={palette.accentText}
                inactiveColor={palette.textMuted}
                wellColor={palette.cardMuted}
                itemSize={itemSize}
                onPress={onPress}
                onLongPress={onLongPress}
                accessibilityLabel={options.tabBarAccessibilityLabel}
                testID={options.tabBarButtonTestID}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 40,
  },
  capsule: {
    borderRadius: 9999,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 12,
    ...Platform.select({
      web: {
        backdropFilter: "blur(16px)",
      },
      default: {},
    }),
  },
  row: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
  },
  activeIndicator: {
    position: "absolute",
    left: 0,
    top: 0,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.32,
    shadowRadius: 12,
    elevation: 6,
  },
  tabPressable: {
    alignItems: "center",
    justifyContent: "center",
  },
  tabWell: {
    alignItems: "center",
    justifyContent: "center",
  },
});
