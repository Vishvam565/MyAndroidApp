import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { useFloatingTabBarClearance } from "@/components/FloatingTabBar";
import { ConflictReviewSection } from "@/components/attend/ConflictReviewSection";
import {
  ActionButton,
  Badge,
  Card,
  Chip,
  SectionTitle,
} from "@/components/attend/UiPrimitives";
import { FIREBASE_CONFIG } from "@/config";
import { DEFAULT_ATTENDANCE_TARGET } from "@/constants/app";
import { useAppPalette } from "@/constants/palette";
import { isValidationSyncErrorMessage } from "@/services/syncEngine";
import {
  useAttendanceActions,
  useAttendanceData,
  useAttendanceNotifications,
  useAttendanceSync,
} from "@/context/AttendanceContext";
import { buildBackupPayload, parseBackupJson } from "@/services/storage";
import { getTodayISODate } from "@/utils/date";
import {
  extractAcademicStartYear,
  formatAcademicYearFourYearRange,
  getProfileInitials,
  validateStudentProfileInput,
} from "@/utils/profileValidation";

export default function ProfileScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const [conflictsY, setConflictsY] = useState<number | null>(null);
  const { state, activeSemester, todayISO } = useAttendanceData();
  const {
    syncStatus,
    conflicts,
    conflictBackups,
    isFirebaseAvailable,
  } = useAttendanceSync();
  const { notificationPreferences, otaUpdate } = useAttendanceNotifications();
  const {
    saveProfile,
    updateSettings,
    updateNotificationPreferences,
    emitNotification,
    restoreState,
    resetAllData,
    signOutCloud,
    deleteCloudAccount,
    syncNow,
    retryFailedSync,
    resolveRecordConflict,
    checkForAppUpdate,
    setUpdateModalVisible,
  } = useAttendanceActions();

  useEffect(() => {
    if (section === "conflicts" && conflictsY !== null) {
      scrollRef.current?.scrollTo({
        y: Math.max(0, conflictsY - 16),
        animated: true,
      });
    }
  }, [section, conflictsY]);

  const profile = state.profile;
  const [editModal, setEditModal] = useState(false);
  const [restoreModal, setRestoreModal] = useState(false);
  const [backupText, setBackupText] = useState("");
  const [deleteAccountModal, setDeleteAccountModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [studentName, setStudentName] = useState(profile?.studentName ?? "");
  const [collegeName, setCollegeName] = useState(profile?.collegeName ?? "");
  const [department, setDepartment] = useState(profile?.department ?? "");
  const [semester, setSemester] = useState(profile?.semester ?? "");
  const [division, setDivision] = useState(profile?.division ?? "");
  const [batch, setBatch] = useState(profile?.batch ?? "");
  const [academicStartYear, setAcademicStartYear] = useState(
    extractAcademicStartYear(profile?.academicYear ?? "2025-2029"),
  );
  const computedAcademicYear =
    formatAcademicYearFourYearRange(academicStartYear);
  const [semesterStartDate, setSemesterStartDate] = useState(
    activeSemester?.startDate ?? getTodayISODate(),
  );
  const [target, setTarget] = useState(
    profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET,
  );
  const [profileError, setProfileError] = useState<string | null>(null);

  const openEdit = () => {
    setStudentName(profile?.studentName ?? "");
    setCollegeName(profile?.collegeName ?? "");
    setDepartment(profile?.department ?? "");
    setSemester(profile?.semester ?? "");
    setDivision(profile?.division ?? "");
    setBatch(profile?.batch ?? "");
    setAcademicStartYear(
      extractAcademicStartYear(profile?.academicYear ?? "2025-2029"),
    );
    setSemesterStartDate(activeSemester?.startDate ?? getTodayISODate());
    setTarget(profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET);
    setProfileError(null);
    setEditModal(true);
  };

  const handleSaveProfile = () => {
    const formattedAcademicYear =
      formatAcademicYearFourYearRange(academicStartYear);
    if (!formattedAcademicYear) {
      setProfileError(
        "Enter a valid 4-digit academic start year (e.g. 2025 for 2025-2029).",
      );
      return;
    }
    const cleanStart = semesterStartDate.trim();
    if (cleanStart && !/^\d{4}-\d{2}-\d{2}$/.test(cleanStart)) {
      setProfileError("Semester start date must be YYYY-MM-DD (e.g. 2026-12-14).");
      return;
    }
    const res = validateStudentProfileInput({
      studentName,
      collegeName,
      department,
      semester,
      division,
      batch,
      academicYear: formattedAcademicYear,
      defaultTargetPercentage: target,
    });
    if (!res.isValid) {
      const firstErr = Object.values(res.errors)[0] ?? "Check profile fields.";
      setProfileError(firstErr);
      return;
    }
    saveProfile(
      {
        ...res.normalized,
        semesterStartDate: cleanStart || undefined,
      },
      true,
    );
    setEditModal(false);
  };

  const handleExportBackup = async () => {
    try {
      const payload = buildBackupPayload(state);
      await Share.share({
        title: "AttendanceOS Backup JSON",
        message: JSON.stringify(payload, null, 2),
      });
      emitNotification({
        id: `sync-backup-export-${new Date().toISOString().slice(0, 10)}`,
        title: "Backup Exported",
        message: "AttendanceOS JSON backup was shared/exported safely.",
        category: "sync",
        actionRoute: "/(tabs)/profile",
        priority: "low",
        reNotifyIfChanged: true,
      });
    } catch {
      emitNotification({
        id: `sync-backup-fail-${new Date().toISOString().slice(0, 10)}`,
        title: "Backup Export Failed",
        message: "Could not share backup JSON on this device.",
        category: "sync",
        actionRoute: "/(tabs)/profile",
        priority: "normal",
        reNotifyIfChanged: true,
      });
      Alert.alert(
        "Export Failed",
        "Could not share backup JSON on this device.",
      );
    }
  };

  const handleRestore = () => {
    const parsed = parseBackupJson(backupText);
    if (!parsed.isValid || !parsed.state) {
      Alert.alert("Restore Failed", parsed.error ?? "Invalid JSON backup.");
      return;
    }
    restoreState(parsed.state);
    emitNotification({
      id: `sync-backup-restore-${new Date().toISOString().slice(0, 10)}`,
      title: "Backup Restored",
      message: "Your AttendanceOS subjects, timetable, and records were restored.",
      category: "sync",
      actionRoute: "/(tabs)/profile",
      priority: "normal",
      reNotifyIfChanged: true,
    });
    setBackupText("");
    setRestoreModal(false);
    Alert.alert("Backup Restored", "Your AttendanceOS data has been restored.");
  };

  const confirmReset = () => {
    Alert.alert(
      "Reset All Data",
      "This deletes your profile, timetable, and all attendance history from this device.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete Everything",
          style: "destructive",
          onPress: () => void resetAllData(),
        },
      ],
    );
  };

  const confirmSignOut = () => {
    const pendingHint =
      syncStatus.pendingCount > 0
        ? ` You have ${syncStatus.pendingCount} pending change(s) stored locally; we will try uploading them first.`
        : "";
    Alert.alert(
      "Sign Out of Cloud Sync",
      `Sign out from ${syncStatus.userEmail ?? "your account"}?${pendingHint}`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign Out",
          style: "destructive",
          onPress: () => void signOutCloud(),
        },
      ],
    );
  };

  const handleDeleteCloudAccount = async () => {
    if (deletingAccount) return;
    setDeleteAccountError(null);
    if (!deletePassword) {
      setDeleteAccountError("Please enter your password to confirm deletion.");
      return;
    }
    setDeletingAccount(true);
    try {
      await deleteCloudAccount(deletePassword);
      setDeletePassword("");
      setDeleteAccountModal(false);
      Alert.alert(
        "Account Deleted",
        "Your cloud account and synced AttendanceOS data have been permanently deleted.",
      );
    } catch (err) {
      setDeleteAccountError(
        err instanceof Error
          ? err.message
          : "Could not delete your cloud account. Please try again.",
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  const syncTone =
    syncStatus.status === "synced"
      ? "success"
      : syncStatus.status === "error" || syncStatus.status === "auth-required"
        ? "danger"
        : syncStatus.status === "offline" || syncStatus.status === "syncing"
          ? "warning"
          : "neutral";

  const syncLabel =
    syncStatus.status === "synced"
      ? "Synced"
      : syncStatus.status === "syncing"
        ? "Syncing"
        : syncStatus.status === "auth-required"
          ? "Sign in again"
          : syncStatus.status === "offline"
            ? syncStatus.pendingCount > 0
              ? "Pending Changes"
              : "Waiting for Internet"
            : syncStatus.status === "error"
              ? "Sync Failed"
              : "Local Only";

  const showSyncDetails = () => {
    const failedItemsCount =
      syncStatus.failedPermanentCount > 0
        ? syncStatus.failedPermanentCount
        : syncStatus.pendingCount;
    const summaryText =
      syncStatus.status === "auth-required"
        ? "Your sign-in session expired or needs re-authentication. Tap Sign In Again to resume syncing; your local attendance is safe."
        : failedItemsCount > 0
          ? `${failedItemsCount} item(s) could not sync to the cloud. Local changes remain safe on this device.`
          : "Cloud sync encountered an error. Local changes remain safe on this device.";
    const debugPayload = [
      `AttendanceOS Sync Debug Info`,
      `Timestamp: ${new Date().toISOString()}`,
      `Project: ${FIREBASE_CONFIG.projectId ?? "unknown"}`,
      `Status: ${syncStatus.status}`,
      `Online: ${String(syncStatus.isOnline)}`,
      `Pending: ${syncStatus.pendingCount}`,
      `Failed: ${syncStatus.failedPermanentCount}`,
      `Merged: ${syncStatus.conflictsResolved}`,
      `Last Synced: ${syncStatus.lastSyncedAt ?? "never"}`,
      `Next Auto Sync: ${syncStatus.nextAutoSyncAt ?? "when online"}`,
      `Error: ${syncStatus.lastError ?? "none"}`,
    ].join("\n");

    Alert.alert("Sync Details", `${summaryText}\n\nLast Synced: ${syncStatus.lastSyncedAt ? new Date(syncStatus.lastSyncedAt).toLocaleString() : "Never"}\nNext Auto Sync: ${syncStatus.nextAutoSyncAt ? new Date(syncStatus.nextAutoSyncAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Pending"}\n\n${syncStatus.lastError ?? "No active sync errors."}`, [
      { text: "Close", style: "cancel" },
      {
        text: "Copy Debug Information",
        onPress: () => {
          void Share.share({ message: debugPayload });
        },
      },
    ]);
  };

  const [versionTapCount, setVersionTapCount] = useState(0);
  const versionTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (versionTapTimerRef.current) {
        clearTimeout(versionTapTimerRef.current);
      }
    };
  }, []);

  const handleVersionTap = () => {
    if (versionTapTimerRef.current) {
      clearTimeout(versionTapTimerRef.current);
    }
    const next = versionTapCount + 1;
    if (next >= 7) {
      setVersionTapCount(0);
      router.push("/debug");
      return;
    }
    setVersionTapCount(next);
    versionTapTimerRef.current = setTimeout(() => {
      setVersionTapCount(0);
    }, 2500);
  };

  const tabBarClearance = useFloatingTabBarClearance();

  return (
    <ScrollView
      ref={scrollRef}
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={[styles.container, { paddingBottom: tabBarClearance }]}
    >
      {/* Student Profile Header */}
      <Card style={styles.profileCard}>
        <Pressable
          onLongPress={() => router.push("/debug")}
          style={[styles.avatar, { backgroundColor: p.primarySoft }]}
        >
          <Text style={[styles.avatarText, { color: p.primary }]}>
            {getProfileInitials(profile?.studentName)}
          </Text>
        </Pressable>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[styles.name, { color: p.text }]}>
            {profile?.studentName || "Student Profile"}
          </Text>
          <Text style={[styles.meta, { color: p.textSecondary }]}>
            {profile?.collegeName || "No college set"}
          </Text>
          <Text style={[styles.meta, { color: p.textMuted }]}>
            {profile
              ? `${profile.department} • ${profile.semester} • ${profile.academicYear} • Div ${profile.division} / ${profile.batch}`
              : "Tap Edit to set academic details"}
          </Text>
        </View>
        <Pressable
          onPress={openEdit}
          style={[styles.editBtn, { backgroundColor: p.cardMuted }]}
        >
          <Ionicons name="create-outline" size={18} color={p.primary} />
        </Pressable>
      </Card>

      {/* Cloud Sync & Account */}
      <SectionTitle title="Cloud Sync & Account" />
      <Card style={{ gap: 10 }}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.prefTitle, { color: p.text }]}>
              {syncStatus.userId
                ? syncStatus.userEmail || "Signed In"
                : "Not Signed In"}
            </Text>
            <Text style={[styles.prefSub, { color: p.textMuted }]}>
              {syncStatus.userId
                ? syncStatus.status === "auth-required"
                  ? "Please sign in again to resume cloud sync."
                  : syncStatus.status === "offline" || !syncStatus.isOnline
                    ? "Offline: changes are saved on this phone and will sync later."
                    : syncStatus.status === "error"
                      ? syncStatus.failedPermanentCount > 0
                        ? `${syncStatus.failedPermanentCount} item(s) could not sync — review details below`
                        : "Cloud sync needs attention — review details below"
                      : `All synced${syncStatus.lastSyncedAt ? ` • Last synced ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}`
                : "Stored locally on this device. Sign in to sync securely with the cloud."}
            </Text>
          </View>
          <Badge label={syncLabel} tone={syncTone} />
        </View>

        {syncStatus.userId ? (
          <>
            <View style={styles.countsRow}>
              <Badge
                label={syncStatus.isOnline ? "Online" : "Offline"}
                tone={syncStatus.isOnline ? "success" : "warning"}
              />
              <Badge
                label={`${syncStatus.pendingCount} Pending`}
                tone={syncStatus.pendingCount > 0 ? "warning" : "neutral"}
              />
              {syncStatus.failedPermanentCount > 0 ? (
                <Badge
                  label={`${syncStatus.failedPermanentCount} Failed`}
                  tone="danger"
                />
              ) : null}
              {syncStatus.conflictsResolved > 0 ? (
                <Badge
                  label={`${syncStatus.conflictsResolved} Merged`}
                  tone="primary"
                />
              ) : null}
            </View>
            <View style={{ gap: 2 }}>
              <Text style={[styles.prefSub, { color: p.textMuted }]}>
                Last successful sync:{" "}
                {syncStatus.lastSyncedAt
                  ? new Date(syncStatus.lastSyncedAt).toLocaleString([], {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "Not synced yet"}
              </Text>
              <Text style={[styles.prefSub, { color: p.textMuted }]}>
                Next eligible auto sync:{" "}
                {syncStatus.nextAutoSyncAt
                  ? new Date(syncStatus.nextAutoSyncAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "When online (every ~2.5h)"}
              </Text>
            </View>
            {syncStatus.lastError ? (
              <View style={{ gap: 6 }}>
                <Text
                  style={{ color: p.danger, fontSize: 12, fontWeight: "600" }}
                >
                  {syncStatus.lastError}
                </Text>
                {isValidationSyncErrorMessage(syncStatus.lastError) ? (
                  <Text style={{ color: p.textMuted, fontSize: 12 }}>
                    A queued record failed cloud schema validation. Tap{" "}
                    &quot;Repair &amp; Retry Failed Changes&quot; to normalize and
                    re-upload it safely without losing local data.
                  </Text>
                ) : null}
              </View>
            ) : null}
            <View style={{ flexDirection: "row", gap: 12 }}>
              <Pressable onPress={showSyncDetails}>
                <Text
                  style={{
                    color: p.primary,
                    fontSize: 12,
                    fontWeight: "700",
                  }}
                >
                  View Sync Details / Copy Debug Info
                </Text>
              </Pressable>
            </View>
            {syncStatus.status === "auth-required" ? (
              <ActionButton
                title="Please sign in again"
                icon="key-outline"
                onPress={() => router.push("/auth?from=profile")}
              />
            ) : null}
            {syncStatus.failedPermanentCount > 0 ? (
              <ActionButton
                title={
                  isValidationSyncErrorMessage(syncStatus.lastError)
                    ? "Repair & Retry Failed Changes"
                    : "Retry Failed Changes"
                }
                icon="refresh-outline"
                variant="secondary"
                disabled={!syncStatus.isOnline}
                onPress={() => void retryFailedSync()}
              />
            ) : null}
            <ActionButton
              title={
                syncStatus.status === "syncing"
                  ? "Syncing with cloud..."
                  : "Sync Now"
              }
              icon="sync-outline"
              variant="secondary"
              disabled={syncStatus.status === "syncing" || !syncStatus.isOnline}
              onPress={() => void syncNow()}
            />
            <ActionButton
              title="Sign Out"
              icon="log-out-outline"
              variant="outline"
              onPress={confirmSignOut}
            />
            <ActionButton
              title="Delete Cloud Account"
              icon="person-remove-outline"
              variant="danger"
              disabled={!syncStatus.isOnline}
              onPress={() => {
                setDeletePassword("");
                setDeleteAccountError(null);
                setDeleteAccountModal(true);
              }}
            />
          </>
        ) : (
          <ActionButton
            title="Sign In or Create Cloud Account"
            icon="cloud-outline"
            disabled={!isFirebaseAvailable}
            onPress={() => router.push("/auth?from=profile")}
          />
        )}
      </Card>

      <View onLayout={(e) => setConflictsY(e.nativeEvent.layout.y)}>
        <ConflictReviewSection
          conflicts={conflicts}
          conflictBackups={conflictBackups}
          subjects={state.subjects}
          slots={state.slots}
          semesters={state.semesters}
          isOnline={syncStatus.isOnline}
          isResolvingGlobally={syncStatus.status === "syncing"}
          onResolve={resolveRecordConflict}
        />
      </View>

      {/* Preferences */}
      <SectionTitle title="Preferences" />
      <Card style={{ gap: 12 }}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.prefTitle, { color: p.text }]}>
              Split Theory & Practical
            </Text>
            <Text style={[styles.prefSub, { color: p.textMuted }]}>
              Show separate Theory and Lab metrics on Dashboard
            </Text>
          </View>
          <Switch
            value={state.settings.splitTheoryPractical}
            onValueChange={(v) => updateSettings({ splitTheoryPractical: v })}
            trackColor={{ false: p.border, true: p.primary }}
          />
        </View>

        <View
          style={[
            styles.switchRow,
            { borderTopWidth: 1, borderTopColor: p.border, paddingTop: 12 },
          ]}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.prefTitle, { color: p.text }]}>
              Low Attendance Alerts
            </Text>
            <Text style={[styles.prefSub, { color: p.textMuted }]}>
              Warn when overall or any subject drops below target
            </Text>
          </View>
          <Switch
            value={state.settings.lowAttendanceAlerts}
            onValueChange={(v) => updateSettings({ lowAttendanceAlerts: v })}
            trackColor={{ false: p.border, true: p.primary }}
          />
        </View>
      </Card>

      {/* Notification Preferences */}
      <SectionTitle title="Notification Preferences" />
      <Card style={{ gap: 12 }}>
        {(
          [
            {
              key: "attendanceReminders",
              title: "Attendance Reminders",
              sub: "Alerts when theory classes are unmarked or updated",
            },
            {
              key: "timetableReminders",
              title: "Timetable Reminders",
              sub: "Daily schedule readiness and timetable change updates",
            },
            {
              key: "practicalReminders",
              title: "Practical / Lab Reminders",
              sub: "Upcoming practical alerts and unmarked lab reminders",
            },
            {
              key: "attendanceWarnings",
              title: "Attendance Warnings",
              sub: "Alert when a subject falls below target or recovers",
            },
            {
              key: "syncNotifications",
              title: "Synchronization Notifications",
              sub: "Offline status, cloud sync completions, and backup alerts",
            },
            {
              key: "appAnnouncements",
              title: "App Announcements",
              sub: "System messages and AttendanceOS update notices",
            },
          ] as const
        ).map((pref, idx) => (
          <View
            key={pref.key}
            style={[
              styles.switchRow,
              idx > 0 && {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: p.border,
                paddingTop: 12,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2, paddingRight: 12 }}>
              <Text style={[styles.prefTitle, { color: p.text }]}>
                {pref.title}
              </Text>
              <Text style={[styles.prefSub, { color: p.textMuted }]}>
                {pref.sub}
              </Text>
            </View>
            <Switch
              value={notificationPreferences[pref.key]}
              onValueChange={(v) => {
                updateNotificationPreferences({ [pref.key]: v });
                emitNotification({
                  id: "sec-notif-prefs-updated",
                  title: "Notification Preferences Updated",
                  message: `${pref.title} turned ${v ? "on" : "off"}.`,
                  category: "security",
                  actionRoute: "/(tabs)/profile",
                  priority: "low",
                  reNotifyIfChanged: true,
                });
              }}
              trackColor={{ false: p.border, true: p.primary }}
              thumbColor={
                Platform.OS === "android"
                  ? notificationPreferences[pref.key]
                    ? p.accent
                    : p.cardMuted
                  : undefined
              }
            />
          </View>
        ))}
      </Card>

      {/* App Updates */}
      <SectionTitle title="App Updates" />
      <Card style={{ gap: 12 }}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, gap: 2, paddingRight: 12 }}>
            <Text style={[styles.prefTitle, { color: p.text }]}>
              AttendanceOS v{Constants.expoConfig?.version ?? "1.0.0"}
            </Text>
            <Text style={[styles.prefSub, { color: p.textMuted }]}>
              {otaUpdate.status === "ready"
                ? "Update downloaded and ready to apply"
                : otaUpdate.status === "available"
                  ? `New release available: ${otaUpdate.releaseNote.releaseLabel}`
                  : otaUpdate.status === "checking"
                    ? "Checking for updates..."
                    : otaUpdate.status === "error"
                      ? "Could not check for updates right now"
                      : "Checks automatically on launch"}
            </Text>
          </View>
          <Badge
            label={
              otaUpdate.status === "ready"
                ? "Ready"
                : otaUpdate.status === "available"
                  ? "Available"
                  : otaUpdate.status === "checking"
                    ? "Checking"
                    : otaUpdate.status === "error"
                      ? "Error"
                      : "Current"
            }
            tone={
              otaUpdate.status === "ready"
                ? "success"
                : otaUpdate.status === "available"
                  ? "warning"
                  : otaUpdate.status === "error"
                    ? "danger"
                    : "neutral"
            }
          />
        </View>
        <ActionButton
          title={
            otaUpdate.status === "checking"
              ? "Checking for Updates..."
              : "Check for Updates"
          }
          icon="refresh-outline"
          variant="secondary"
          disabled={otaUpdate.status === "checking"}
          onPress={() => {
            setUpdateModalVisible(true);
            void checkForAppUpdate(true);
          }}
        />
      </Card>

      {/* Backup & Data */}
      <SectionTitle title="Backup & Data" />
      <Card style={{ gap: 12 }}>
        <View
          style={{
            flexDirection: "row",
            borderRadius: 12,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: p.border,
            backgroundColor: p.cardMuted,
            overflow: "hidden",
          }}
        >
          {[
            { label: "Subjects", value: state.subjects.length },
            { label: "Slots", value: state.slots.length },
            { label: "Records", value: state.attendanceRecords.length },
          ].map((stat, idx) => (
            <View
              key={stat.label}
              style={[
                {
                  flex: 1,
                  alignItems: "center",
                  paddingVertical: 10,
                  gap: 2,
                },
                idx > 0 && {
                  borderLeftWidth: StyleSheet.hairlineWidth,
                  borderLeftColor: p.border,
                },
              ]}
            >
              <Text style={{ fontSize: 16, fontWeight: "700", color: p.text }}>
                {stat.value}
              </Text>
              <Text style={{ fontSize: 11, fontWeight: "600", color: p.textMuted }}>
                {stat.label}
              </Text>
            </View>
          ))}
        </View>

        <ActionButton
          title="Export JSON Backup"
          icon="download-outline"
          variant="secondary"
          onPress={() => void handleExportBackup()}
        />
        <ActionButton
          title="Restore from JSON Backup"
          icon="cloud-upload-outline"
          variant="outline"
          onPress={() => setRestoreModal(true)}
        />
        <ActionButton
          title="Reset All Data"
          icon="trash-outline"
          variant="danger"
          onPress={confirmReset}
        />
      </Card>

      <Pressable
        onPress={handleVersionTap}
        style={{ alignItems: "center", paddingVertical: 12, marginTop: 4 }}
      >
        <Text style={{ color: p.textMuted, fontSize: 12, fontWeight: "500" }}>
          AttendanceOS v{Constants.expoConfig?.version ?? "1.0.0"}
        </Text>
      </Pressable>

      {/* Edit Profile Modal */}
      <Modal
        visible={editModal}
        transparent
        animationType="slide"
        onRequestClose={() => setEditModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: p.card, borderColor: p.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: p.text }]}>
                Edit Profile
              </Text>
              <Pressable onPress={() => setEditModal(false)}>
                <Ionicons name="close" size={22} color={p.textMuted} />
              </Pressable>
            </View>
            <ScrollView
              contentContainerStyle={{ gap: 10 }}
              keyboardShouldPersistTaps="handled"
            >
              <TextInput
                value={studentName}
                onChangeText={setStudentName}
                placeholder="Student Name"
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
              <TextInput
                value={collegeName}
                onChangeText={setCollegeName}
                placeholder="College / University *"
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
              <TextInput
                value={department}
                onChangeText={setDepartment}
                placeholder="Department *"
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
              <TextInput
                value={semester}
                onChangeText={setSemester}
                placeholder="Semester"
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
              <View style={{ gap: 4 }}>
                <Text style={[styles.prefSub, { color: p.textSecondary }]}>
                  Academic Start Year (4-Year Span)
                </Text>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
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
                        borderColor: p.border,
                        color: p.text,
                      },
                    ]}
                  />
                  <Badge
                    label={computedAcademicYear ?? "YYYY-YYYY"}
                    tone={computedAcademicYear ? "primary" : "neutral"}
                  />
                </View>
              </View>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput
                  value={division}
                  onChangeText={setDivision}
                  placeholder="Div"
                  placeholderTextColor={p.textMuted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
                <TextInput
                  value={batch}
                  onChangeText={setBatch}
                  placeholder="Batch"
                  placeholderTextColor={p.textMuted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
              </View>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <TextInput
                  value={semesterStartDate}
                  onChangeText={setSemesterStartDate}
                  placeholder="Semester Start (YYYY-MM-DD)"
                  placeholderTextColor={p.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
                <Chip
                  label="Today"
                  selected={semesterStartDate.trim() === todayISO}
                  onPress={() => setSemesterStartDate(todayISO)}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={[styles.prefTitle, { color: p.text }]}>
                  Target %: {target}%
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Chip
                    label="-5%"
                    selected={false}
                    onPress={() => setTarget((v) => Math.max(50, v - 5))}
                  />
                  <Chip
                    label="+5%"
                    selected={false}
                    onPress={() => setTarget((v) => Math.min(95, v + 5))}
                  />
                </View>
              </View>
              {profileError ? (
                <Text
                  style={{ color: p.danger, fontSize: 12, fontWeight: "600" }}
                >
                  {profileError}
                </Text>
              ) : null}
              <ActionButton
                title="Save Changes"
                icon="checkmark"
                onPress={handleSaveProfile}
              />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Restore Backup Modal */}
      <Modal
        visible={restoreModal}
        transparent
        animationType="slide"
        onRequestClose={() => setRestoreModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: p.card, borderColor: p.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: p.text }]}>
                Restore JSON Backup
              </Text>
              <Pressable onPress={() => setRestoreModal(false)}>
                <Ionicons name="close" size={22} color={p.textMuted} />
              </Pressable>
            </View>
            <ScrollView
              contentContainerStyle={{ gap: 12 }}
              keyboardShouldPersistTaps="handled"
            >
              <TextInput
                value={backupText}
                onChangeText={setBackupText}
                multiline
                numberOfLines={6}
                placeholder="Paste AttendanceOS JSON backup here..."
                placeholderTextColor={p.textMuted}
                style={[
                  styles.input,
                  {
                    height: 140,
                    textAlignVertical: "top",
                    backgroundColor: p.cardMuted,
                    borderColor: p.border,
                    color: p.text,
                  },
                ]}
              />
              <ActionButton
                title="Restore Backup"
                icon="cloud-download"
                onPress={handleRestore}
              />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Delete Cloud Account Modal */}
      <Modal
        visible={deleteAccountModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!deletingAccount) setDeleteAccountModal(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: p.card, borderColor: p.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: p.danger }]}>
                Delete Cloud Account
              </Text>
              <Pressable
                onPress={() => {
                  if (!deletingAccount) setDeleteAccountModal(false);
                }}
              >
                <Ionicons name="close" size={22} color={p.textMuted} />
              </Pressable>
            </View>
            <Text style={[styles.prefSub, { color: p.textSecondary }]}>
              This permanently removes your cloud authentication login and all synced
              semesters, subjects, timetables, holidays, and attendance records from{" "}
              {syncStatus.userEmail ?? "your account"} and clears this device cache.
            </Text>
            <TextInput
              value={deletePassword}
              onChangeText={setDeletePassword}
              placeholder="Enter current password to confirm"
              placeholderTextColor={p.textMuted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              editable={!deletingAccount}
              style={[
                styles.input,
                {
                  backgroundColor: p.cardMuted,
                  borderColor: p.border,
                  color: p.text,
                },
              ]}
            />
            {deleteAccountError ? (
              <Text style={{ color: p.danger, fontSize: 12, fontWeight: "600" }}>
                {deleteAccountError}
              </Text>
            ) : null}
            <ActionButton
              title={deletingAccount ? "Deleting Account..." : "Permanently Delete Account"}
              icon="trash-outline"
              variant="danger"
              disabled={deletingAccount || !syncStatus.isOnline}
              onPress={() => void handleDeleteCloudAccount()}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 24, paddingBottom: 112 },
  profileCard: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 18, fontWeight: "800" },
  name: { fontSize: 17, fontWeight: "800" },
  meta: { fontSize: 12 },
  editBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  prefTitle: { fontSize: 14, fontWeight: "700" },
  prefSub: { fontSize: 12, marginTop: 2 },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  countsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 20,
    paddingBottom: 32,
    gap: 12,
    maxHeight: "85%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  modalTitle: { fontSize: 18, fontWeight: "800" },
  input: {
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },
});
