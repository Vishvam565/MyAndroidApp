import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ActionButton, Chip } from "@/components/attend/UiPrimitives";
import { useAppPalette } from "@/constants/palette";
import { useAttendance } from "@/context/AttendanceContext";
import { validateAuthCredentials } from "@/services/authService";

export interface CloudAuthSuccessPayload {
  hasCompletedProfile: boolean;
  syncError: string | null;
}

export function CloudAuthForm({
  onSuccess,
  initialMode = "signin",
}: {
  onSuccess: (payload: CloudAuthSuccessPayload) => void;
  initialMode?: "signin" | "signup";
}) {
  const p = useAppPalette();
  const {
    signInCloud,
    signUpCloud,
    sendCloudPasswordReset,
    isFirebaseAvailable,
  } = useAttendance();

  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const switchMode = (nextMode: "signin" | "signup") => {
    if (busy) return;
    setMode(nextMode);
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleSubmit = async () => {
    if (busy) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const validationError = validateAuthCredentials(email, password, {
      requirePassword: true,
      confirmPassword: mode === "signup" ? confirmPassword : undefined,
    });
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setBusy(true);
    try {
      const outcome =
        mode === "signin"
          ? await signInCloud(email.trim(), password)
          : await signUpCloud(email.trim(), password);

      setPassword("");
      setConfirmPassword("");
      onSuccess(outcome);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Authentication failed. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    if (busy) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const validationError = validateAuthCredentials(email, "", {
      requirePassword: false,
    });
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setBusy(true);
    try {
      await sendCloudPasswordReset(email.trim());
      setInfoMsg(
        `Password reset email sent to ${email.trim()}. Check your inbox.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not send password reset email.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.modeRow}>
        <Chip
          label="Sign In"
          selected={mode === "signin"}
          onPress={() => switchMode("signin")}
        />
        <Chip
          label="Create Account"
          selected={mode === "signup"}
          onPress={() => switchMode("signup")}
        />
      </View>

      <Text style={[styles.helperText, { color: p.textSecondary }]}>
        Existing attendance, subjects, and timetable data stored offline on this
        device will be preserved and synced privately to your account.
      </Text>

      {!isFirebaseAvailable ? (
        <View
          style={[
            styles.banner,
            { backgroundColor: p.dangerSoft, borderColor: p.danger },
          ]}
        >
          <Ionicons name="alert-circle-outline" size={18} color={p.danger} />
          <Text style={[styles.bannerText, { color: p.danger }]}>
            Firebase Authentication is not configured in this build.
          </Text>
        </View>
      ) : null}

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: p.textSecondary }]}>
          Email Address
        </Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          editable={!busy}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
          placeholder="student@college.edu"
          placeholderTextColor={p.textMuted}
          style={[
            styles.input,
            {
              backgroundColor: p.cardMuted,
              borderColor: p.border,
              color: p.text,
            },
          ]}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: p.textSecondary }]}>Password</Text>
        <View
          style={[
            styles.passwordWrap,
            { backgroundColor: p.cardMuted, borderColor: p.border },
          ]}
        >
          <TextInput
            value={password}
            onChangeText={setPassword}
            editable={!busy}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={mode === "signup" ? "new-password" : "password"}
            textContentType={mode === "signup" ? "newPassword" : "password"}
            placeholder="Minimum 6 characters"
            placeholderTextColor={p.textMuted}
            style={[styles.passwordInput, { color: p.text }]}
          />
          <Pressable
            onPress={() => setShowPassword((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={
              showPassword ? "Hide password" : "Show password"
            }
            hitSlop={10}
            style={styles.eyeBtn}
          >
            <Ionicons
              name={showPassword ? "eye-off-outline" : "eye-outline"}
              size={20}
              color={p.textSecondary}
            />
          </Pressable>
        </View>
      </View>

      {mode === "signup" ? (
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: p.textSecondary }]}>
            Confirm Password
          </Text>
          <View
            style={[
              styles.passwordWrap,
              { backgroundColor: p.cardMuted, borderColor: p.border },
            ]}
          >
            <TextInput
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              editable={!busy}
              secureTextEntry={!showConfirmPassword}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Re-enter password"
              placeholderTextColor={p.textMuted}
              style={[styles.passwordInput, { color: p.text }]}
            />
            <Pressable
              onPress={() => setShowConfirmPassword((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel={
                showConfirmPassword
                  ? "Hide confirm password"
                  : "Show confirm password"
              }
              hitSlop={10}
              style={styles.eyeBtn}
            >
              <Ionicons
                name={showConfirmPassword ? "eye-off-outline" : "eye-outline"}
                size={20}
                color={p.textSecondary}
              />
            </Pressable>
          </View>
        </View>
      ) : null}

      {errorMsg ? (
        <View
          style={[
            styles.banner,
            { backgroundColor: p.dangerSoft, borderColor: p.danger },
          ]}
        >
          <Ionicons name="alert-circle" size={18} color={p.danger} />
          <Text style={[styles.bannerText, { color: p.danger }]}>
            {errorMsg}
          </Text>
        </View>
      ) : null}

      {infoMsg ? (
        <View
          style={[
            styles.banner,
            { backgroundColor: p.successSoft, borderColor: p.success },
          ]}
        >
          <Ionicons name="checkmark-circle" size={18} color={p.success} />
          <Text style={[styles.bannerText, { color: p.success }]}>
            {infoMsg}
          </Text>
        </View>
      ) : null}

      {busy ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={p.primary} />
          <Text style={[styles.loadingText, { color: p.textSecondary }]}>
            {mode === "signin"
              ? "Signing in & syncing cloud data..."
              : "Creating account & syncing..."}
          </Text>
        </View>
      ) : null}

      <ActionButton
        title={
          busy
            ? "Connecting..."
            : mode === "signin"
              ? "Sign In & Sync"
              : "Create Account & Sync"
        }
        icon="cloud-done-outline"
        disabled={busy || !isFirebaseAvailable}
        onPress={() => void handleSubmit()}
      />

      {mode === "signin" ? (
        <Pressable
          onPress={() => void handleForgotPassword()}
          disabled={busy}
          style={styles.forgotBtn}
        >
          <Text style={[styles.forgotText, { color: p.primary }]}>
            Forgot Password?
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  modeRow: { flexDirection: "row", gap: 8 },
  helperText: { fontSize: 12, lineHeight: 18 },
  fieldGroup: { gap: 6 },
  label: { fontSize: 12, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 14,
  },
  passwordWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 15,
    paddingLeft: 14,
    paddingRight: 10,
  },
  passwordInput: {
    flex: 1,
    paddingVertical: 11,
    fontSize: 14,
  },
  eyeBtn: {
    padding: 6,
  },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 2,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: "600",
  },
  forgotBtn: {
    alignSelf: "center",
    paddingVertical: 6,
  },
  forgotText: {
    fontSize: 13,
    fontWeight: "700",
  },
});
