import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  CloudAuthForm,
  type CloudAuthSuccessPayload,
} from "@/components/attend/CloudAuthForm";
import { ActionButton, Badge, Card } from "@/components/attend/UiPrimitives";
import { APP_NAME } from "@/constants/app";
import { useAppPalette } from "@/constants/palette";
import { useAttendance } from "@/context/AttendanceContext";

export default function CloudAuthScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const params = useLocalSearchParams<{ from?: string; mode?: string }>();
  const { syncStatus, state, signOutCloud, syncNow } = useAttendance();

  const handleSuccess = ({
    hasCompletedProfile,
    syncError,
  }: CloudAuthSuccessPayload) => {
    if (syncError) {
      Alert.alert(
        "Signed In (Sync Pending)",
        `Your account is signed in, but initial cloud sync hit an issue: ${syncError}. Your local data is safe and will sync automatically.`,
      );
      if (!hasCompletedProfile && params.mode !== "signup") {
        // Do not start onboarding while the existing cloud profile could not
        // be checked. The dashboard uses only this account's local cache and
        // sync will retry when connectivity returns.
        router.replace("/");
        return;
      }
    }

    if (hasCompletedProfile) {
      router.replace("/");
      return;
    }

    if (params.from === "profile") {
      router.replace("/(tabs)/profile");
      return;
    }

    router.replace("/onboarding?step=profile");
  };

  const handleContinueSignedIn = () => {
    if (state.profile?.onboardingCompleted) {
      router.replace("/");
    } else if (params.from === "profile") {
      router.replace("/(tabs)/profile");
    } else {
      router.replace("/onboarding?step=profile");
    }
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/onboarding");
    }
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: p.background }]}
      edges={["bottom"]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.brandHero, { backgroundColor: p.hero }]}>
            <Image
              source={
                p.mode === "dark"
                  ? require("@/assets/images/dark-hero-gradient.png")
                  : require("@/assets/images/green-hero-gradient.png")
              }
              contentFit="cover"
              style={styles.gradient}
            />
            <View
              style={[
                styles.iconBox,
                { backgroundColor: "rgba(255,255,255,0.14)" },
              ]}
            >
              <Ionicons
                name="calendar-number-outline"
                size={30}
                color={p.heroAccent}
              />
            </View>
            <Text style={[styles.brandName, { color: p.heroText }]}>
              {APP_NAME}
            </Text>
            <Text style={[styles.brandSubtitle, { color: p.heroText }]}>
              A clear view of classes and attendance.
            </Text>
          </View>

          <View style={{ gap: 6 }}>
            <Badge label="PRIVATE CLOUD SYNC" tone="primary" />
            <Text style={[styles.title, { color: p.text }]}>
              {syncStatus.userId ? "Cloud Account Active" : "Welcome Back"}
            </Text>
            <Text style={[styles.subtitle, { color: p.textSecondary }]}>
              Sign in to sync your timetable and attendance across devices.
            </Text>
          </View>

          {syncStatus.userId ? (
            <Card style={styles.card}>
              <Text style={[styles.signedTitle, { color: p.text }]}>
                Signed in as {syncStatus.userEmail || "Student"}
              </Text>
              <Text style={[styles.signedSub, { color: p.textSecondary }]}>
                Your local offline cache is connected to Cloud Firestore.
              </Text>
              <ActionButton
                title="Continue"
                icon="arrow-forward"
                onPress={handleContinueSignedIn}
              />
              <ActionButton
                title="Sync Now"
                icon="sync-outline"
                variant="secondary"
                onPress={() => void syncNow()}
              />
              <ActionButton
                title="Sign Out"
                icon="log-out-outline"
                variant="outline"
                onPress={() => void signOutCloud()}
              />
            </Card>
          ) : (
            <Card style={styles.card}>
              <CloudAuthForm
                initialMode={params.mode === "signup" ? "signup" : "signin"}
                onSuccess={handleSuccess}
              />
            </Card>
          )}

          <Pressable onPress={handleBack} style={styles.offlineLink}>
            <Ionicons name="arrow-back" size={16} color={p.textSecondary} />
            <Text style={[styles.offlineText, { color: p.textSecondary }]}>
              {params.from === "profile"
                ? "Back to Profile"
                : "Back to Welcome (Continue Offline)"}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  gradient: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  safe: { flex: 1 },
  scroll: { padding: 20, gap: 18, paddingBottom: 36 },
  brandHero: {
    alignItems: "center",
    borderRadius: 26,
    overflow: "hidden",
    paddingVertical: 25,
    paddingHorizontal: 18,
    gap: 8,
  },
  iconBox: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  brandName: { fontSize: 25, fontWeight: "800", letterSpacing: -0.5 },
  brandSubtitle: { fontSize: 13, opacity: 0.82 },
  title: { fontSize: 22, fontWeight: "800" },
  subtitle: { fontSize: 13, lineHeight: 19 },
  card: { gap: 12 },
  signedTitle: { fontSize: 16, fontWeight: "800" },
  signedSub: { fontSize: 13, lineHeight: 18 },
  offlineLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
  },
  offlineText: { fontSize: 13, fontWeight: "600" },
});
