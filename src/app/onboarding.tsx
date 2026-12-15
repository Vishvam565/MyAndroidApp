import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Badge, ActionButton, Card, Chip } from "@/components/attend/UiPrimitives";
import { ThemeToggleButton } from "@/components/ThemeToggleButton";
import {
  ACADEMIC_YEAR_OPTIONS,
  APP_NAME,
  APP_SUBTITLE,
  DEFAULT_ATTENDANCE_TARGET,
  SEMESTER_OPTIONS,
} from "@/constants/app";
import { useAppPalette } from "@/constants/palette";
import { useAttendance } from "@/context/AttendanceContext";
import {
  extractAcademicStartYear,
  formatAcademicYearFourYearRange,
  type ProfileFieldErrors,
  validateStudentProfileInput,
} from "@/utils/profileValidation";

export default function OnboardingScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const params = useLocalSearchParams<{ step?: string }>();
  const { saveProfile, syncStatus } = useAttendance();

  const [stepOverride, setStep] = useState<"welcome" | "profile" | null>(null);
  const step =
    stepOverride ?? (syncStatus.userId || params.step === "profile" ? "profile" : "welcome");
  const [studentName, setStudentName] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [department, setDepartment] = useState("");
  const [semester, setSemester] = useState<string>(SEMESTER_OPTIONS[0]);
  const [division, setDivision] = useState("");
  const [batch, setBatch] = useState("");
  const [academicStartYear, setAcademicStartYear] = useState<string>("2025");
  const computedAcademicYear =
    formatAcademicYearFourYearRange(academicStartYear);
  const [target, setTarget] = useState(DEFAULT_ATTENDANCE_TARGET);
  const [errors, setErrors] = useState<ProfileFieldErrors>({});

  const handleSubmitProfile = () => {
    const formattedAcademicYear =
      formatAcademicYearFourYearRange(academicStartYear);
    const result = validateStudentProfileInput({
      studentName,
      collegeName,
      department,
      semester,
      division,
      batch,
      academicYear: formattedAcademicYear ?? academicStartYear,
      defaultTargetPercentage: target,
    });

    if (!result.isValid) {
      setErrors(result.errors);
      return;
    }

    setErrors({});
    saveProfile(result.normalized, true);
    router.replace("/");
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: p.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          {step === "welcome" ? (
            <View style={styles.welcomeWrap}>
              <View style={[styles.logoBox, { backgroundColor: p.hero }]}>
                <Ionicons
                  name="calendar-number-outline"
                  size={40}
                  color={p.heroAccent}
                />
              </View>
              <Text style={[styles.title, { color: p.text }]}>{APP_NAME}</Text>
              <Text style={[styles.subtitle, { color: p.textSecondary }]}>
                {APP_SUBTITLE}
              </Text>

              <Card style={styles.featureCard}>
                <FeatureRow
                  icon="checkmark-done-circle"
                  title="1-Tap Daily Attendance"
                  desc="Mark Present, Absent, or Cancelled and get instant safe-bunk or recovery counts."
                />
                <FeatureRow
                  icon="calendar-outline"
                  title="Timetable Import"
                  desc="Bring in your weekly classes, including theory and practical sessions."
                />
                <FeatureRow
                  icon="analytics"
                  title="Smart Alerts & Reports"
                  desc="Separate Theory vs Practical tracking, risk warnings, and JSON/CSV export."
                />
              </Card>

              <View style={styles.btnStack}>
                <ActionButton
                  title="Sign In"
                  icon="log-in-outline"
                  onPress={() => router.push("/auth?mode=signin")}
                />
                <ActionButton
                  title="Create Account"
                  icon="person-add-outline"
                  variant="outline"
                  onPress={() => router.push("/auth?mode=signup")}
                />
                <ActionButton
                  title="Continue Offline"
                  icon="phone-portrait-outline"
                  variant="secondary"
                  onPress={() => setStep("profile")}
                />
              </View>
            </View>
          ) : (
            <View style={styles.formWrap}>
              <Pressable
                onPress={() => setStep("welcome")}
                style={styles.backRow}
              >
                <Ionicons name="arrow-back" size={20} color={p.primary} />
                <Text style={[styles.backText, { color: p.primary }]}>
                  Back
                </Text>
              </Pressable>

              <Text style={[styles.formTitle, { color: p.text }]}>
                Academic Profile
              </Text>
              <Text style={[styles.formSubtitle, { color: p.textSecondary }]}>
                Personalize your semester and attendance threshold.
              </Text>

              <Card style={styles.formCard}>
                <InputField
                  label="Your Name (optional)"
                  value={studentName}
                  onChangeText={setStudentName}
                  placeholder="Enter your name"
                  error={errors.studentName}
                />
                <InputField
                  label="College / University *"
                  value={collegeName}
                  onChangeText={setCollegeName}
                  placeholder="Enter your college or university"
                  error={errors.collegeName}
                />
                <InputField
                  label="Department / Branch *"
                  value={department}
                  onChangeText={setDepartment}
                  placeholder="Enter your department or branch"
                  error={errors.department}
                />

                <Text style={[styles.fieldLabel, { color: p.textSecondary }]}>
                  Semester *
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipRow}
                >
                  {SEMESTER_OPTIONS.map((opt) => (
                    <Chip
                      key={opt}
                      label={opt}
                      selected={semester === opt}
                      onPress={() => setSemester(opt)}
                    />
                  ))}
                </ScrollView>

                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>
                    <InputField
                      label="Division *"
                      value={division}
                      onChangeText={setDivision}
                      placeholder="A"
                      error={errors.division}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <InputField
                      label="Batch *"
                      value={batch}
                      onChangeText={setBatch}
                      placeholder="B1"
                      error={errors.batch}
                    />
                  </View>
                </View>

                <Text style={[styles.fieldLabel, { color: p.textSecondary }]}>
                  Academic Start Year * (4-Year Span)
                </Text>
                <View style={styles.yearInputRow}>
                  <TextInput
                    value={academicStartYear}
                    onChangeText={(v) =>
                      setAcademicStartYear(v.replace(/\D/g, "").slice(0, 4))
                    }
                    placeholder="Start Year (e.g. 2025)"
                    placeholderTextColor={p.textMuted}
                    keyboardType="number-pad"
                    maxLength={4}
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        backgroundColor: p.cardMuted,
                        borderColor: errors.academicYear ? p.danger : p.border,
                        borderRadius: 15,
                        color: p.text,
                      },
                    ]}
                  />
                  <Badge
                    label={computedAcademicYear ?? "YYYY-YYYY"}
                    tone={computedAcademicYear ? "primary" : "neutral"}
                  />
                </View>
                <View style={styles.yearPresetRow}>
                  {ACADEMIC_YEAR_OPTIONS.map((yr) => {
                    const yrStart = extractAcademicStartYear(yr);
                    const selected = computedAcademicYear === yr;
                    return (
                      <Pressable
                        key={yr}
                        accessibilityRole="button"
                        onPress={() => setAcademicStartYear(yrStart)}
                        style={[
                          styles.yearPresetBtn,
                          {
                            backgroundColor: selected ? p.primary : p.cardMuted,
                            borderColor: selected ? p.primary : p.border,
                          },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          style={[
                            styles.yearPresetText,
                            { color: selected ? p.accentText : p.textSecondary },
                          ]}
                        >
                          {yr}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {errors.academicYear ? (
                  <Text style={[styles.errorText, { color: p.danger }]}>
                    {errors.academicYear}
                  </Text>
                ) : null}

                <View style={styles.targetRow}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.fieldLabel,
                        { color: p.textSecondary, marginBottom: 2 },
                      ]}
                    >
                      Target Attendance %
                    </Text>
                    <Text style={[styles.targetHint, { color: p.textMuted }]}>
                      Used for bunk & recovery alerts
                    </Text>
                  </View>
                  <View style={styles.stepper}>
                    <Pressable
                      onPress={() => setTarget((v) => Math.max(50, v - 5))}
                      style={[
                        styles.stepBtn,
                        { backgroundColor: p.cardMuted, borderColor: p.border },
                      ]}
                    >
                      <Ionicons name="remove" size={18} color={p.text} />
                    </Pressable>
                    <Text style={[styles.targetVal, { color: p.primary }]}>
                      {target}%
                    </Text>
                    <Pressable
                      onPress={() => setTarget((v) => Math.min(95, v + 5))}
                      style={[
                        styles.stepBtn,
                        { backgroundColor: p.cardMuted, borderColor: p.border },
                      ]}
                    >
                      <Ionicons name="add" size={18} color={p.text} />
                    </Pressable>
                  </View>
                </View>
              </Card>

              <View style={styles.btnStack}>
                <ActionButton
                  title="Save & Go to Dashboard"
                  icon="checkmark-circle"
                  onPress={handleSubmitProfile}
                />
              </View>
            </View>
          )}
        </ScrollView>
        <View style={styles.themeTogglePosition}>
          <ThemeToggleButton />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function FeatureRow({
  icon,
  title,
  desc,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  desc: string;
}) {
  const p = useAppPalette();
  return (
    <View style={styles.featureRow}>
      <View style={[styles.featureIcon, { backgroundColor: p.primarySoft }]}>
        <Ionicons name={icon} size={20} color={p.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.featureTitle, { color: p.text }]}>{title}</Text>
        <Text style={[styles.featureDesc, { color: p.textSecondary }]}>
          {desc}
        </Text>
      </View>
    </View>
  );
}

function InputField({
  label,
  value,
  onChangeText,
  placeholder,
  error,
}: {
  label: string;
  value: string;
  onChangeText: (val: string) => void;
  placeholder: string;
  error?: string;
}) {
  const p = useAppPalette();
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.inputGroup}>
      <Text style={[styles.fieldLabel, { color: p.textSecondary }]}>
        {label}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={p.textMuted}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          styles.input,
          {
            backgroundColor: p.cardMuted,
            borderColor: error ? p.danger : focused ? p.primary : p.border,
            borderRadius: 15,
            color: p.text,
          },
        ]}
      />
      {error ? (
        <Text style={[styles.errorText, { color: p.danger }]}>{error}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  themeTogglePosition: {
    position: "absolute",
    top: 8,
    right: 10,
    zIndex: 2,
  },
  safe: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 36 },
  welcomeWrap: { alignItems: "center", gap: 12, paddingTop: 18 },
  logoBox: {
    width: 84,
    height: 84,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  title: { fontSize: 30, fontWeight: "800", letterSpacing: -0.5 },
  subtitle: { fontSize: 15, textAlign: "center", marginBottom: 8 },
  featureCard: { width: "100%", gap: 16, marginVertical: 8 },
  featureRow: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  featureIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  featureTitle: { fontSize: 14, fontWeight: "700" },
  featureDesc: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  btnStack: { width: "100%", gap: 10, marginTop: 14 },
  formWrap: { gap: 12 },
  backRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  backText: { fontSize: 14, fontWeight: "700" },
  formTitle: { fontSize: 24, fontWeight: "800" },
  formSubtitle: { fontSize: 14, marginBottom: 4 },
  formCard: { gap: 14 },
  inputGroup: { gap: 6 },
  fieldLabel: { fontSize: 12, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 14,
  },
  errorText: { fontSize: 12, fontWeight: "600" },
  chipRow: { flexDirection: "row", gap: 8, paddingVertical: 2 },
  yearInputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  yearPresetRow: { flexDirection: "row", gap: 6, paddingVertical: 2 },
  yearPresetBtn: {
    flex: 1,
    paddingHorizontal: 4,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  yearPresetText: {
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
  },
  twoCol: { flexDirection: "row", gap: 12 },
  targetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  targetHint: { fontSize: 12 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  targetVal: {
    fontSize: 16,
    fontWeight: "800",
    minWidth: 44,
    textAlign: "center",
  },
});
