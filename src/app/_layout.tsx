import {
  DefaultTheme,
  Stack,
  ThemeProvider,
  useRouter,
  useSegments,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import "@/services/backgroundSync";
import { runStartupSelfCheck } from "@/config";
import { PALETTES } from "@/constants/palette";
import { ThemeToggleButton } from "@/components/ThemeToggleButton";
import { AnimatedSplashOverlay } from "@/components/AnimatedSplashOverlay";
import { UpdateAvailableModal } from "@/components/attend/UpdateAvailableModal";
import { AttendanceProvider, useAttendance } from "@/context/AttendanceContext";
import { getStartupRedirect } from "@/utils/startupFlow";

export { AppErrorBoundary as ErrorBoundary } from "@/components/AppErrorBoundary";

type GlobalErrorHandler = (error: unknown, isFatal?: boolean) => void;
const globalErrorUtils = (
  globalThis as unknown as {
    ErrorUtils?: {
      getGlobalHandler?: () => GlobalErrorHandler;
      setGlobalHandler?: (handler: GlobalErrorHandler) => void;
    };
  }
).ErrorUtils;

if (
  globalErrorUtils?.getGlobalHandler &&
  globalErrorUtils?.setGlobalHandler
) {
  const prevHandler = globalErrorUtils.getGlobalHandler();
  globalErrorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    console.error("[GlobalJSHandler]", { isFatal: Boolean(isFatal), error });
    prevHandler?.(error, isFatal);
  });
}

export const unstable_settings = {
  anchor: "(tabs)",
};

void SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const {
    isHydrated,
    isStartupProfileResolved,
    storageError,
    retryHydration,
    resolvedTheme,
    state,
    syncStatus,
    otaUpdate,
    updateModalVisible,
    setUpdateModalVisible,
    checkForAppUpdate,
    downloadAppUpdate,
    applyAppUpdate,
  } =
    useAttendance();
  const router = useRouter();
  const segments = useSegments();
  const palette = PALETTES[resolvedTheme];
  const [introVisible, setIntroVisible] = useState(true);
  const selfCheckRanRef = useRef(false);

  const handleIntroFinished = useCallback(() => {
    setIntroVisible(false);
  }, []);

  useEffect(() => {
    if (isHydrated) {
      void SplashScreen.hideAsync();
      if (!selfCheckRanRef.current) {
        selfCheckRanRef.current = true;
        void runStartupSelfCheck();
      }
    }
  }, [isHydrated]);

  useEffect(() => {
    if (!isHydrated || storageError) return;
    const destination = getStartupRedirect({
      isHydrated,
      isAuthenticated: Boolean(syncStatus.userId),
      isProfileResolved: isStartupProfileResolved,
      onboardingCompleted: Boolean(state.profile?.onboardingCompleted),
      currentSegment: segments[0],
    });
    if (destination) router.replace(destination);
  }, [
    isHydrated,
    isStartupProfileResolved,
    storageError,
    state.profile?.onboardingCompleted,
    syncStatus.userId,
    segments,
    router,
  ]);

  if (!isHydrated) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: palette.background,
        }}
      >
        <ActivityIndicator size="large" color={palette.primary} />
      </View>
    );
  }

  if (storageError) {
    return (
      <View
        style={[
          styles.storageErrorWrap,
          { backgroundColor: palette.background },
        ]}
      >
        <View
          style={[
            styles.storageErrorCard,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.storageErrorTitle, { color: palette.text }]}>
            Local Storage Initialization Error
          </Text>
          <Text
            style={[styles.storageErrorBody, { color: palette.textSecondary }]}
          >
            {storageError}
          </Text>
          <Text style={[styles.storageErrorHint, { color: palette.textMuted }]}>
            No existing attendance or timetable data has been deleted or
            modified.
          </Text>
          <Pressable
            onPress={() => void retryHydration()}
            style={[styles.retryBtn, { backgroundColor: palette.primary }]}
          >
            <Text style={[styles.retryBtnText, { color: palette.accentText }]}>
              Retry Initialization
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const navTheme = {
    ...DefaultTheme,
    colors: {
      ...DefaultTheme.colors,
      primary: palette.primary,
      background: palette.background,
      card: palette.card,
      text: palette.text,
      border: palette.border,
      notification: palette.primary,
    },
  };

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={resolvedTheme === "dark" ? "light" : "dark"} />
      <>
        <View style={{ flex: 1 }}>
          <Stack
            screenOptions={{
              headerRight: () => <ThemeToggleButton />,
              headerStyle: {
                backgroundColor: palette.background,
              },
              headerTintColor: palette.text,
              headerTitleStyle: { fontWeight: "700", color: palette.text },
              headerShadowVisible: false,
              contentStyle: { backgroundColor: palette.background },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen
              name="onboarding"
              options={{ headerShown: false, gestureEnabled: false }}
            />
            <Stack.Screen
              name="auth"
              options={{ title: "Cloud Sync Sign In", presentation: "modal" }}
            />
            <Stack.Screen
              name="timetable-import"
              options={{ title: "Import Timetable", presentation: "modal" }}
            />
            <Stack.Screen
              name="subject/[id]"
              options={{ title: "Subject Details" }}
            />
            <Stack.Screen
              name="notifications"
              options={{ title: "Notifications" }}
            />
            <Stack.Screen
              name="pdf-report"
              options={{ title: "Attendance PDF" }}
            />
            <Stack.Screen
              name="debug"
              options={{ title: "Diagnostics" }}
            />
          </Stack>
        </View>
        {isHydrated && introVisible ? (
          <AnimatedSplashOverlay onFinished={handleIntroFinished} />
        ) : null}
        <UpdateAvailableModal
          visible={updateModalVisible && !introVisible}
          otaUpdate={otaUpdate}
          isSyncing={syncStatus.status === "syncing"}
          pendingCount={syncStatus.pendingCount}
          onUpdateNow={() => void downloadAppUpdate()}
          onApplyRestart={() => {
            void applyAppUpdate().then((res) => {
              if (!res.applied && res.reason) {
                console.warn("[UpdateManager] Restart deferred:", res.reason);
              }
            });
          }}
          onCheckAgain={() => void checkForAppUpdate(true)}
          onLater={() => setUpdateModalVisible(false)}
        />
      </>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <AttendanceProvider>
      <RootNavigator />
    </AttendanceProvider>
  );
}

const styles = StyleSheet.create({
  storageErrorWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  storageErrorCard: {
    width: "100%",
    maxWidth: 420,
    borderWidth: 1,
    borderRadius: 18,
    padding: 20,
    gap: 10,
  },
  storageErrorTitle: {
    fontSize: 18,
    fontWeight: "800",
  },
  storageErrorBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  storageErrorHint: {
    fontSize: 12,
    lineHeight: 17,
  },
  retryBtn: {
    marginTop: 6,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  retryBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },
});
