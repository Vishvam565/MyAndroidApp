import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import React from "react";

import { FloatingTabBar } from "@/components/FloatingTabBar";
import { ThemeToggleButton } from "@/components/ThemeToggleButton";
import { useAppPalette } from "@/constants/palette";

function TabIcon({
  name,
  color,
  size,
}: {
  name: keyof typeof Ionicons.glyphMap;
  color: unknown;
  size: number;
}) {
  const p = useAppPalette();
  return (
    <Ionicons
      name={name}
      size={size}
      color={typeof color === "string" ? color : p.primary}
    />
  );
}

export default function TabsLayout() {
  const p = useAppPalette();

  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{
        headerStyle: {
          backgroundColor: p.background,
        },
        headerTintColor: p.text,
        headerTitleStyle: { fontWeight: "700", color: p.text },
        headerRight: () => <ThemeToggleButton />,
        headerShadowVisible: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ color, size }) => (
            <TabIcon name="home-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="timetable"
        options={{
          title: "Timetable",
          tabBarIcon: ({ color, size }) => (
            <TabIcon name="calendar-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="attendance"
        options={{
          title: "Attendance",
          tabBarIcon: ({ color, size }) => (
            <TabIcon
              name="checkmark-circle-outline"
              size={size}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: "Reports",
          tabBarIcon: ({ color, size }) => (
            <TabIcon name="bar-chart-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, size }) => (
            <TabIcon name="person-outline" size={size} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
