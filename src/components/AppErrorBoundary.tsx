import type { ErrorBoundaryProps } from "expo-router";
import React, { useEffect } from "react";
import { Pressable, StyleSheet, Text, View, useColorScheme } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { PALETTES } from "@/constants/palette";

export function AppErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const scheme = useColorScheme();
  const p = PALETTES[scheme === "dark" ? "dark" : "light"];

  useEffect(() => {
    console.error("[AppErrorBoundary] Unhandled render error:", error);
  }, [error]);

  return (
    <SafeAreaView style={[styles.wrap, { backgroundColor: p.background }]}>
      <View
        style={[
          styles.card,
          { backgroundColor: p.card, borderColor: p.border },
        ]}
      >
        <Text style={[styles.title, { color: p.text }]}>
          Something went wrong
        </Text>
        <Text style={[styles.body, { color: p.textSecondary }]}>
          An unexpected error occurred. Your attendance data on this device is
          safe.
        </Text>
        {error?.message ? (
          <Text style={[styles.detail, { color: p.textMuted }]} numberOfLines={3}>
            {error.message}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => void retry()}
          style={[styles.btn, { backgroundColor: p.accent }]}
        >
          <Text style={[styles.btnText, { color: p.accentText }]}>Retry</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    borderWidth: 1,
    borderRadius: 18,
    padding: 20,
    gap: 10,
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  detail: {
    fontSize: 12,
    lineHeight: 17,
  },
  btn: {
    marginTop: 6,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  btnText: {
    fontSize: 14,
    fontWeight: "700",
  },
});
