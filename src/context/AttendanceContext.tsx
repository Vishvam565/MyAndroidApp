import * as Network from "expo-network";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";

import {
  initWebAnalyticsSafely,
  isFirebaseConfigured,
} from "@/config/firebase";
import { DEFAULT_ATTENDANCE_TARGET, SUBJECT_COLORS } from "@/constants/app";
import { ThemeModeContext } from "@/constants/palette";
import {
  deleteCurrentAuthUser,
  ensureAutoFirebaseSession,
  reauthenticateCurrentUser,
  sendPasswordReset,
  signInWithEmail,
  signOutCurrentUser,
  signUpWithEmail,
  subscribeToAuthState,
  type AuthUserSummary,
} from "@/services/authService";
import {
  deleteAllUserCloudData,
  flushOutboxToFirestore,
  subscribeToUserCloudUpdates,
  SyncAuthRequiredError,
  syncResolvedConflictRecord,
  syncWithFirestore,
} from "@/services/firestoreSyncService";
import {
  AUTO_SYNC_INTERVAL_MS,
  computeNextAutoSyncAt,
  registerBackgroundSyncAsync,
  shouldSyncOnForegroundResume,
  unregisterBackgroundSyncAsync,
} from "@/services/backgroundSync";
import {
  registerForReleasePushNotifications,
  subscribeToReleaseNotificationTaps,
  unregisterDevicePushToken,
} from "@/services/pushNotifications";
import {
  applyOtaUpdateSafely,
  checkForOtaUpdate,
  createInitialOtaUpdateState,
  downloadOtaUpdate,
  type OtaUpdateState,
} from "@/services/updateManager";
import {
  claimLocalDataForUser,
  clearOwnerLocalData,
  computeSyncCounters,
  enqueueSlotWrite,
  getInstallDeviceId,
  getLastSyncTimestamp,
  loadAttendanceWatermarks,
  loadConflictBackups,
  loadHolidaySnapshots,
  loadLocalState,
  loadNotificationPreferences,
  loadOutboxItems,
  loadUnresolvedConflicts,
  loadUserNotifications,
  loadThemePreference,
  LOCAL_OWNER_UID,
  removeUnresolvedConflict,
  requeueFailedOutboxItems,
  saveConflictResolutionBackup,
  saveHolidaySnapshots,
  saveLocalState,
  saveNotificationPreferences,
  saveThemePreference,
  saveUserNotifications,
} from "@/services/localDb";
import {
  clearAllNotifications,
  countUnreadNotifications,
  DEFAULT_NOTIFICATION_PREFERENCES,
  deleteNotificationById,
  evaluateGenuineNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  upsertNotification,
  type CreateNotificationInput,
} from "@/services/notificationEngine";
import { DEFAULT_APP_STATE } from "@/services/storage";
import {
  getAttendanceDedupKey,
  getDeterministicAttendanceId,
  isTrueDivergentConflict,
  resolveConflictChoice,
  type AttendanceWatermarkEntry,
} from "@/services/syncEngine";
import {
  applyHolidayToState,
  editHolidayInState,
  getApplicableHolidayForDate,
  previewHolidayImpact,
  reconcileExistingHolidaysToState,
  removeHolidayFromState,
  resolveTargetSemesterForDate,
  type HolidayAttendanceSnapshot,
  type HolidayImpactPreview,
} from "@/utils/holidayEngine";
import type {
  AppNotification,
  AppPersistedState,
  AppSettings,
  AttendanceRecord,
  AttendanceStatus,
  ConflictResolutionBackup,
  DayOfWeek,
  ISODateString,
  NotificationPreferences,
  ParsedTimetableRecord,
  RecordConflictItem,
  Semester,
  SlotType,
  StudentProfile,
  StudentProfileInput,
  SyncStatusSnapshot,
  TimetableException,
  TimetableSlot,
  ThemePreference,
} from "@/types/domain";
import {
  buildEngineSessionsFromSchedule,
  calculateOverallAttendanceReport,
  computeSemesterLookbackDays,
  type OverallAttendanceReport,
} from "@/utils/attendanceCalculationEngine";
import {
  buildAttendanceWarnings,
  type AttendanceWarningItem,
} from "@/utils/attendanceWarnings";
import { getTodayISODate, parseISODateLocal, shiftISODate } from "@/utils/date";
import { normalizeMultiBatchInput } from "@/utils/cohortFilters";
import { buildDailySchedule } from "@/utils/scheduleEngine";
import {
  commitTimetableDraftToState,
  normalizeCommitOptions,
  updateSubjectInState,
  type CommitTimetableOptions,
  type UpdateSubjectDetailsInput,
} from "@/utils/timetableVersioning";

interface AddSlotInput {
  subjectId?: string;
  subjectCode: string;
  subjectName: string;
  dayOfWeek: DayOfWeek;
  startTime: string;
  endTime: string;
  room?: string;
  faculty?: string;
  slotType: SlotType;
  division?: string;
  batch?: string;
}

export interface AttendanceDataContextValue {
  isHydrated: boolean;
  isStartupProfileResolved: boolean;
  storageError: string | null;
  resolvedTheme: "light" | "dark";
  todayISO: ISODateString;
  state: AppPersistedState;
  activeSemester: Semester | null;
  overallReport: OverallAttendanceReport;
  warnings: AttendanceWarningItem[];
  isFirebaseAvailable: boolean;
}

export interface AttendanceSyncContextValue {
  syncStatus: SyncStatusSnapshot;
  conflicts: RecordConflictItem[];
  conflictBackups: ConflictResolutionBackup[];
  isFirebaseAvailable: boolean;
}

export interface AttendanceNotificationsContextValue {
  notifications: AppNotification[];
  unreadNotificationCount: number;
  notificationPreferences: NotificationPreferences;
  otaUpdate: OtaUpdateState;
  updateModalVisible: boolean;
}

export interface AttendanceActionsContextValue {
  setThemePreference: (preference: ThemePreference) => void;
  markNotificationAsRead: (id: string) => void;
  markAllNotificationsAsRead: () => void;
  deleteNotification: (id: string) => void;
  clearNotifications: () => void;
  updateNotificationPreferences: (
    partial: Partial<NotificationPreferences>,
  ) => void;
  emitNotification: (input: Omit<CreateNotificationInput, "userId">) => void;
  saveProfile: (
    input: StudentProfileInput,
    completeOnboarding?: boolean,
  ) => void;
  updateSettings: (partial: Partial<AppSettings>) => void;
  addManualSlot: (input: AddSlotInput) => void;
  deleteSlot: (slotId: string) => void;
  updateSubjectTarget: (subjectId: string, targetPercentage: number) => void;
  updateSubjectDetails: (
    input: Omit<UpdateSubjectDetailsInput, "nowISO">,
  ) => { ok: boolean; error?: string };
  deleteSubject: (subjectId: string) => void;
  commitParsedTimetable: (
    records: readonly ParsedTimetableRecord[],
    replaceExistingOrOptions?: boolean | CommitTimetableOptions,
  ) => void;
  markAttendance: (params: {
    dateISO: ISODateString;
    slotId: string;
    subjectId: string;
    status: AttendanceStatus;
    slotType?: SlotType;
    startTime?: string;
    endTime?: string;
    subjectCode?: string;
    subjectName?: string;
  }) => void;
  previewHoliday: (dateISO: ISODateString) => HolidayImpactPreview;
  markHoliday: (dateISO: ISODateString, title?: string) => void;
  editHoliday: (
    holidayId: string,
    updates: { dateISO?: ISODateString; title: string },
  ) => void;
  removeHoliday: (dateISOOrId: string) => void;
  toggleHoliday: (dateISO: ISODateString, title?: string) => void;
  addExtraClass: (params: {
    dateISO: ISODateString;
    subjectId: string;
    startTime: string;
    endTime: string;
    room?: string;
    slotType?: SlotType;
    reason?: string;
  }) => void;
  restoreState: (next: AppPersistedState) => void;
  resetAllData: () => Promise<void>;
  signInCloud: (
    email: string,
    password: string,
  ) => Promise<{ hasCompletedProfile: boolean; syncError: string | null }>;
  signUpCloud: (
    email: string,
    password: string,
  ) => Promise<{ hasCompletedProfile: boolean; syncError: string | null }>;
  sendCloudPasswordReset: (email: string) => Promise<void>;
  signOutCloud: () => Promise<void>;
  deleteCloudAccount: (password: string) => Promise<void>;
  syncNow: (options?: {
    forceFullPull?: boolean;
    includeExhausted?: boolean;
  }) => Promise<void>;
  retryFailedSync: () => Promise<void>;
  retryHydration: () => Promise<void>;
  resolveRecordConflict: (
    recordKey: string,
    choice: "local" | "remote",
  ) => Promise<{ ok: boolean; error?: string }>;
  checkForAppUpdate: (manual?: boolean) => Promise<void>;
  downloadAppUpdate: () => Promise<void>;
  applyAppUpdate: () => Promise<{ applied: boolean; reason: string | null }>;
  setUpdateModalVisible: (visible: boolean) => void;
}

type AttendanceContextValue = AttendanceDataContextValue &
  AttendanceSyncContextValue &
  AttendanceNotificationsContextValue &
  AttendanceActionsContextValue;

const AttendanceDataContext = createContext<AttendanceDataContextValue | null>(null);
const AttendanceSyncContext = createContext<AttendanceSyncContextValue | null>(null);
const AttendanceNotificationsContext = createContext<AttendanceNotificationsContextValue | null>(null);
const AttendanceActionsContext = createContext<AttendanceActionsContextValue | null>(null);
const AttendanceContext = createContext<AttendanceContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function ensureSemester(
  state: AppPersistedState,
  profile: StudentProfile | null,
): Semester {
  const existing =
    state.semesters.find((s) => !s.deletedAt && s.isActive) ??
    state.semesters.find((s) => !s.deletedAt);
  if (existing) return existing;

  const now = new Date().toISOString();
  const todayISO = getTodayISODate();
  return {
    id: makeId("sem"),
    name: profile
      ? `${profile.semester} • ${profile.academicYear}`
      : "Current Semester",
    startDate: todayISO,
    endDate: shiftISODate(todayISO, 150),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
}

function isNetworkOnline(net: {
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
}): boolean {
  return net.isConnected !== false && net.isInternetReachable !== false;
}

export function AttendanceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [state, setState] = useState<AppPersistedState>(DEFAULT_APP_STATE);
  const [themePreference, setThemePreferenceState] =
    useState<ThemePreference>("light");
  const [isHydrated, setIsHydrated] = useState(false);
  const [isStartupProfileResolved, setIsStartupProfileResolved] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [todayISO, setTodayISO] = useState<ISODateString>(() =>
    getTodayISODate(),
  );

  const [authUser, setAuthUser] = useState<AuthUserSummary | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [failedPermanentCount, setFailedPermanentCount] = useState(0);
  const [otaUpdate, setOtaUpdate] = useState<OtaUpdateState>(() =>
    createInitialOtaUpdateState(),
  );
  const [updateModalVisible, setUpdateModalVisible] = useState(false);
  const dismissedReleaseIdRef = useRef<string | null>(null);
  const otaUpdateRef = useRef(otaUpdate);
  useEffect(() => {
    otaUpdateRef.current = otaUpdate;
  }, [otaUpdate]);
  const [conflicts, setConflicts] = useState<RecordConflictItem[]>([]);
  const [conflictBackups, setConflictBackups] = useState<ConflictResolutionBackup[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const lastSyncedAtRef = useRef<string | null>(null);
  useEffect(() => {
    lastSyncedAtRef.current = lastSyncedAt;
  }, [lastSyncedAt]);
  const [conflictsResolved, setConflictsResolved] = useState(0);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notificationPreferences, setNotificationPreferences] =
    useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);

  const skipNextSaveRef = useRef(true);
  const prevPersistedStateRef = useRef<AppPersistedState>(DEFAULT_APP_STATE);
  const ownerUidRef = useRef<string>(LOCAL_OWNER_UID);
  const isOnlineRef = useRef<boolean>(true);
  const hasCheckedNetworkRef = useRef<boolean>(false);
  const pendingCountRef = useRef<number>(0);
  const lastSyncErrorRef = useRef<string | null>(null);
  const debounceSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const inFlightInteractiveAuthUidRef = useRef<string | null>(null);
  const isHydratedRef = useRef<boolean>(false);
  const explicitSignOutRef = useRef<boolean>(false);
  const hasInitialAuthSettledRef = useRef<boolean>(false);
  const lastResumeSyncAtRef = useRef<number>(0);
  const attWatermarksRef = useRef<Record<string, AttendanceWatermarkEntry>>({});
  const holidaySnapshotsRef = useRef<Record<string, HolidayAttendanceSnapshot>>({});
  const notificationsRef = useRef<AppNotification[]>([]);
  const notificationPrefsRef = useRef<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES,
  );
  const stateRef = useRef<AppPersistedState>(state);
  const conflictsRef = useRef<RecordConflictItem[]>(conflicts);

  const ownerUid = authUser?.uid ?? LOCAL_OWNER_UID;

  const setNotificationsStateAndPersist = useCallback(
    (uid: string, nextList: AppNotification[]) => {
      notificationsRef.current = nextList;
      if (ownerUidRef.current === uid) {
        setNotifications(nextList);
      }
      void enqueueSlotWrite(`notif:${uid}`, () =>
        saveUserNotifications(uid, nextList),
      ).catch((err) => {
        console.warn("Failed to persist notifications:", err);
      });
    },
    [],
  );

  const emitNotification = useCallback(
    (input: Omit<CreateNotificationInput, "userId">) => {
      const uid = ownerUidRef.current;
      const res = upsertNotification(
        notificationsRef.current,
        { ...input, userId: uid },
        notificationPrefsRef.current,
      );
      if (res.changed) {
        setNotificationsStateAndPersist(uid, res.next);
      }
    },
    [setNotificationsStateAndPersist],
  );

  const markNotificationAsRead = useCallback(
    (id: string) => {
      const uid = ownerUidRef.current;
      const res = markNotificationRead(notificationsRef.current, id);
      if (res.changed) {
        setNotificationsStateAndPersist(uid, res.next);
      }
    },
    [setNotificationsStateAndPersist],
  );

  const markAllNotificationsAsRead = useCallback(() => {
    const uid = ownerUidRef.current;
    const res = markAllNotificationsRead(notificationsRef.current);
    if (res.changed) {
      setNotificationsStateAndPersist(uid, res.next);
    }
  }, [setNotificationsStateAndPersist]);

  const deleteNotification = useCallback(
    (id: string) => {
      const uid = ownerUidRef.current;
      const res = deleteNotificationById(notificationsRef.current, id);
      if (res.changed) {
        setNotificationsStateAndPersist(uid, res.next);
      }
    },
    [setNotificationsStateAndPersist],
  );

  const clearNotifications = useCallback(() => {
    const uid = ownerUidRef.current;
    setNotificationsStateAndPersist(uid, clearAllNotifications());
  }, [setNotificationsStateAndPersist]);

  const updateNotificationPreferences = useCallback(
    (partial: Partial<NotificationPreferences>) => {
      const uid = ownerUidRef.current;
      const nextPrefs: NotificationPreferences = {
        ...notificationPrefsRef.current,
        ...partial,
      };
      notificationPrefsRef.current = nextPrefs;
      setNotificationPreferences(nextPrefs);
      void enqueueSlotWrite(`notifprefs:${uid}`, () =>
        saveNotificationPreferences(uid, nextPrefs),
      ).catch((err) => {
        console.warn("Failed to persist notification preferences:", err);
      });
    },
    [],
  );

  const setThemePreference = useCallback((preference: ThemePreference) => {
    setThemePreferenceState(preference);
    void saveThemePreference(preference).catch((err) => {
      console.warn("Failed to persist AttendanceOS theme preference:", err);
    });
  }, []);

  useEffect(() => {
    ownerUidRef.current = ownerUid;
    isOnlineRef.current = isOnline;
    stateRef.current = state;
    conflictsRef.current = conflicts;
  }, [ownerUid, isOnline, state, conflicts]);

  const refreshSyncCounters = useCallback(
    async (
      uid: string,
      stateSnapshot?: AppPersistedState,
    ): Promise<{
      pendingCount: number;
      failedPermanentCount: number;
      lastOutboxError: string | null;
    }> => {
      if (uid === LOCAL_OWNER_UID) {
        pendingCountRef.current = 0;
        setPendingCount(0);
        setFailedPermanentCount(0);
        setConflicts([]);
        setConflictBackups([]);
        return { pendingCount: 0, failedPermanentCount: 0, lastOutboxError: null };
      }
      const [items, unresolved, backups, watermarks, holSnaps] = await Promise.all([
        loadOutboxItems(uid),
        loadUnresolvedConflicts(uid),
        loadConflictBackups(uid),
        loadAttendanceWatermarks(uid),
        loadHolidaySnapshots(uid),
      ]);
      attWatermarksRef.current = watermarks;
      holidaySnapshotsRef.current = holSnaps;
      const counters = computeSyncCounters(
        items,
        stateSnapshot ?? prevPersistedStateRef.current,
      );
      pendingCountRef.current = counters.pendingCount;
      setPendingCount(counters.pendingCount);
      setFailedPermanentCount(counters.failedPermanentCount);
      setConflicts(unresolved.filter(isTrueDivergentConflict));
      setConflictBackups(backups);
      const firstErrorItem =
        items.find((i) => i.status === "failed_permanent" && Boolean(i.lastError)) ??
        items.find((i) => Boolean(i.lastError));
      return {
        pendingCount: counters.pendingCount,
        failedPermanentCount: counters.failedPermanentCount,
        lastOutboxError: firstErrorItem?.lastError ?? null,
      };
    },
    [],
  );

  const persistHolidaySnapshotsSafely = useCallback(
    (nextSnapshots: Record<string, HolidayAttendanceSnapshot>) => {
      holidaySnapshotsRef.current = nextSnapshots;
      const uid = ownerUidRef.current;
      void enqueueSlotWrite(`holsnap:${uid}`, () =>
        saveHolidaySnapshots(uid, nextSnapshots),
      ).catch((err) => {
        console.warn("Failed to persist holiday restoration snapshots:", err);
      });
    },
    [],
  );

  const syncForUser = useCallback(
    async (
      uid: string,
      options: {
        forceFullPull?: boolean;
        includeExhausted?: boolean;
        forceRefreshToken?: boolean;
      } = {},
    ) => {
      if (uid === LOCAL_OWNER_UID || !isFirebaseConfigured()) return;
      if (!isOnlineRef.current) {
        await refreshSyncCounters(uid);
        return;
      }

      setIsSyncing(true);
      const hadPendingOrError =
        pendingCountRef.current > 0 || Boolean(lastSyncErrorRef.current);
      lastSyncErrorRef.current = null;
      setLastSyncError(null);
      setAuthRequired(false);
      try {
        const res = await syncWithFirestore(uid, options);
      if (ownerUidRef.current !== uid) return;

        const holRecon = reconcileExistingHolidaysToState(res.mergedState, {
          watermarks: attWatermarksRef.current,
          snapshots: holidaySnapshotsRef.current,
        });
        if (holRecon.changed) {
          attWatermarksRef.current = holRecon.nextWatermarks;
          persistHolidaySnapshotsSafely(holRecon.nextSnapshots);
          skipNextSaveRef.current = false;
          prevPersistedStateRef.current = res.mergedState;
          setState(holRecon.nextState);
        } else {
          const unchanged =
            JSON.stringify(prevPersistedStateRef.current) ===
            JSON.stringify(res.mergedState);
          if (!unchanged) {
            skipNextSaveRef.current = true;
            prevPersistedStateRef.current = res.mergedState;
            setState(res.mergedState);
          }
        }
        setIsStartupProfileResolved(true);
        setLastSyncedAt(res.syncedAt);
        setConflicts(res.unresolvedConflicts.filter(isTrueDivergentConflict));
        if (res.conflictsResolved > 0) {
          setConflictsResolved((prev) => prev + res.conflictsResolved);
        }
        const postCounters = await refreshSyncCounters(uid, res.mergedState);
        if (postCounters.failedPermanentCount > 0 && postCounters.lastOutboxError) {
          lastSyncErrorRef.current = postCounters.lastOutboxError;
          setLastSyncError(postCounters.lastOutboxError);
        } else if (postCounters.pendingCount > 0 && postCounters.lastOutboxError) {
          lastSyncErrorRef.current = postCounters.lastOutboxError;
          setLastSyncError(postCounters.lastOutboxError);
        } else if (hadPendingOrError && postCounters.pendingCount === 0) {
          emitNotification({
            id: `sync-ok-${getTodayISODate()}`,
            title: "Cloud Sync Complete",
            message: "Your attendance and timetable records are synchronized.",
            category: "sync",
            actionRoute: "/(tabs)/profile",
            priority: "low",
            reNotifyIfChanged: true,
          });
        }
      } catch (err) {
        if (ownerUidRef.current !== uid) return;
        if (err instanceof SyncAuthRequiredError) {
          setAuthRequired(true);
        }
        const errMsg = err instanceof Error ? err.message : "Cloud sync failed.";
        lastSyncErrorRef.current = errMsg;
        setLastSyncError(errMsg);
        emitNotification({
          id: `sync-err-${getTodayISODate()}`,
          title:
            err instanceof SyncAuthRequiredError
              ? "Cloud Sync Sign-In Required"
              : "Cloud Sync Failed",
          message: errMsg,
          category: err instanceof SyncAuthRequiredError ? "security" : "sync",
          actionRoute: "/(tabs)/profile",
          priority: "high",
          reNotifyIfChanged: true,
        });
        setIsStartupProfileResolved(
          Boolean(prevPersistedStateRef.current.profile?.onboardingCompleted),
        );
        await refreshSyncCounters(uid, prevPersistedStateRef.current);
      } finally {
        if (ownerUidRef.current === uid) {
          setIsSyncing(false);
        }
      }
    },
    [emitNotification, persistHolidaySnapshotsSafely, refreshSyncCounters],
  );

  const syncNow = useCallback(
    async (
      options: {
        forceFullPull?: boolean;
        includeExhausted?: boolean;
        forceRefreshToken?: boolean;
      } = {},
    ) => {
      const uid = ownerUidRef.current;
      if (uid === LOCAL_OWNER_UID) return;
      await requeueFailedOutboxItems(uid);
      await refreshSyncCounters(uid);
      await syncForUser(uid, {
        ...options,
        includeExhausted: options.includeExhausted ?? true,
        forceRefreshToken: options.forceRefreshToken ?? true,
      });
    },
    [refreshSyncCounters, syncForUser],
  );

  const retryFailedSync = useCallback(async () => {
    const uid = ownerUidRef.current;
    if (uid === LOCAL_OWNER_UID) return;
    await requeueFailedOutboxItems(uid);
    await refreshSyncCounters(uid);
    await syncForUser(uid, { includeExhausted: true, forceRefreshToken: true });
  }, [refreshSyncCounters, syncForUser]);

  const scheduleDebouncedSync = useCallback(
    (uid: string) => {
      if (
        uid === LOCAL_OWNER_UID ||
        !isOnlineRef.current ||
        !isFirebaseConfigured()
      )
        return;
      if (debounceSyncTimerRef.current) {
        clearTimeout(debounceSyncTimerRef.current);
      }
      debounceSyncTimerRef.current = setTimeout(() => {
        debounceSyncTimerRef.current = null;
        void syncForUser(uid);
      }, 650);
    },
    [syncForUser],
  );

  useEffect(() => {
    void initWebAnalyticsSafely();
  }, []);

  useEffect(() => {
    let active = true;
    Network.getNetworkStateAsync()
      .then((net) => {
        if (!active) return;
        const online = isNetworkOnline(net);
        isOnlineRef.current = online;
        hasCheckedNetworkRef.current = true;
        setIsOnline(online);
      })
      .catch((err) => {
        if (!active) return;
        hasCheckedNetworkRef.current = true;
        console.warn("[Network] Initial network state check failed:", err);
      });

    const sub = Network.addNetworkStateListener((net) => {
      if (!active) return;
      const online = isNetworkOnline(net);
      const wasOnline = isOnlineRef.current;
      const wasOffline = !wasOnline;
      isOnlineRef.current = online;
      setIsOnline(online);
      if (hasCheckedNetworkRef.current && ownerUidRef.current !== LOCAL_OWNER_UID) {
        if (wasOnline && !online) {
          emitNotification({
            id: `net-offline-${getTodayISODate()}`,
            title: "Offline Mode Active",
            message: "Changes are saved safely on this device and will sync when you are back online.",
            category: "sync",
            actionRoute: "/(tabs)/profile",
            priority: "normal",
            reNotifyIfChanged: true,
          });
        } else if (wasOffline && online) {
          emitNotification({
            id: `net-online-${getTodayISODate()}`,
            title: "Connection Restored",
            message: "Back online. Checking pending updates with Cloud Sync.",
            category: "sync",
            actionRoute: "/(tabs)/profile",
            priority: "low",
            reNotifyIfChanged: true,
          });
        }
      }
      hasCheckedNetworkRef.current = true;
      if (online && wasOffline) {
        if (ownerUidRef.current !== LOCAL_OWNER_UID) {
          void syncForUser(ownerUidRef.current, { includeExhausted: true });
        } else if (isFirebaseConfigured() && !explicitSignOutRef.current) {
          void ensureAutoFirebaseSession();
        }
      }
    });

    return () => {
      active = false;
      sub?.remove?.();
    };
  }, [emitNotification, syncForUser]);

  useEffect(() => {
    let active = true;
    let cloudUnsub: (() => void) | null = null;

    const attachCloudListener = (uid: string) =>
      subscribeToUserCloudUpdates(
        uid,
        () => {
          if (ownerUidRef.current === uid && isOnlineRef.current) {
            void syncForUser(uid);
          }
        },
        (classified) => {
          if (ownerUidRef.current !== uid) return;
          if (classified.kind === "auth") {
            setAuthRequired(true);
          }
          lastSyncErrorRef.current = classified.message;
          setLastSyncError(classified.message);
        },
      );

    if (isFirebaseConfigured() && !explicitSignOutRef.current) {
      void ensureAutoFirebaseSession();
    }

    const authUnsub = subscribeToAuthState((user) => {
      void (async () => {
        const nextUid = user?.uid ?? LOCAL_OWNER_UID;
        const handledInteractively =
          user !== null &&
          (inFlightInteractiveAuthUidRef.current === "__pending__" ||
            inFlightInteractiveAuthUidRef.current === user.uid);

        if (
          hasInitialAuthSettledRef.current &&
          ownerUidRef.current === nextUid &&
          isHydratedRef.current
        ) {
          setAuthUser(user);
          setAuthRequired(false);
          if (user && isFirebaseConfigured() && !cloudUnsub) {
            cloudUnsub = attachCloudListener(user.uid);
          }
          if (handledInteractively && user) {
            inFlightInteractiveAuthUidRef.current = user.uid;
          }
          return;
        }

        if (cloudUnsub) {
          cloudUnsub();
          cloudUnsub = null;
        }
        if (debounceSyncTimerRef.current) {
          clearTimeout(debounceSyncTimerRef.current);
          debounceSyncTimerRef.current = null;
        }

        // Stop rendering the previous owner's cache while the next owner's
        // cache is being restored. This also keeps the persistence effect from
        // writing the cleared transition state to either account.
        if (!handledInteractively) {
          isHydratedRef.current = false;
          setIsHydrated(false);
          setIsStartupProfileResolved(!user);
          skipNextSaveRef.current = true;
          setState(DEFAULT_APP_STATE);
        } else if (user) {
          inFlightInteractiveAuthUidRef.current = user.uid;
        }
        ownerUidRef.current = nextUid;
        setAuthUser(user);
        setAuthRequired(false);

        if (user && isFirebaseConfigured()) {
          cloudUnsub = attachCloudListener(user.uid);
        }

        if (handledInteractively) {
          hasInitialAuthSettledRef.current = true;
          return;
        }

        lastSyncErrorRef.current = null;
        setLastSyncError(null);
        setStorageError(null);
        try {
          if (user) {
            await claimLocalDataForUser(user.uid);
          }

          const [
            loaded,
            lastSync,
            outbox,
            unresolved,
            backups,
            watermarks,
            holSnaps,
            storedTheme,
            loadedNotifs,
            loadedNotifPrefs,
          ] = await Promise.all([
            loadLocalState(nextUid),
            getLastSyncTimestamp(nextUid),
            loadOutboxItems(nextUid),
            loadUnresolvedConflicts(nextUid),
            loadConflictBackups(nextUid),
            loadAttendanceWatermarks(nextUid),
            loadHolidaySnapshots(nextUid),
            loadThemePreference(),
            loadUserNotifications(nextUid),
            loadNotificationPreferences(nextUid),
          ]);

          if (!active) return;
          attWatermarksRef.current = watermarks;
          notificationsRef.current = loadedNotifs;
          notificationPrefsRef.current = loadedNotifPrefs;
          setNotifications(loadedNotifs);
          setNotificationPreferences(loadedNotifPrefs);
          const holRecon = reconcileExistingHolidaysToState(loaded, {
            watermarks,
            snapshots: holSnaps,
          });
          if (holRecon.changed) {
            attWatermarksRef.current = holRecon.nextWatermarks;
            persistHolidaySnapshotsSafely(holRecon.nextSnapshots);
            skipNextSaveRef.current = false;
            prevPersistedStateRef.current = loaded;
            setState(holRecon.nextState);
          } else {
            holidaySnapshotsRef.current = holSnaps;
            skipNextSaveRef.current = true;
            prevPersistedStateRef.current = loaded;
            setState(loaded);
          }
          const willSyncAtStartup = Boolean(
            user && isFirebaseConfigured() && isOnlineRef.current,
          );
          setIsStartupProfileResolved(
            !willSyncAtStartup || Boolean(loaded.profile?.onboardingCompleted),
          );
          setThemePreferenceState(
            storedTheme ?? loaded.settings.theme ?? "light",
          );
          setLastSyncedAt(lastSync);
          const startupCounters = computeSyncCounters(outbox, loaded);
          pendingCountRef.current = startupCounters.pendingCount;
          setPendingCount(startupCounters.pendingCount);
          setFailedPermanentCount(startupCounters.failedPermanentCount);
          const startupOutboxErr =
            outbox.find((i) => i.status === "failed_permanent" && Boolean(i.lastError)) ??
            outbox.find((i) => Boolean(i.lastError));
          if (startupOutboxErr?.lastError) {
            lastSyncErrorRef.current = startupOutboxErr.lastError;
            setLastSyncError(startupOutboxErr.lastError);
          }
          setConflicts(unresolved.filter(isTrueDivergentConflict));
          setConflictBackups(backups);
          hasInitialAuthSettledRef.current = true;
          isHydratedRef.current = true;
          setIsHydrated(true);

          if (willSyncAtStartup && user) {
            void syncForUser(user.uid, {
              forceFullPull: !loaded.profile?.onboardingCompleted,
            });
          }
        } catch (err) {
          if (!active) return;
          setStorageError(
            err instanceof Error
              ? err.message
              : "Local database could not be initialized on this device.",
          );
          hasInitialAuthSettledRef.current = true;
          isHydratedRef.current = true;
          setIsHydrated(true);
        }
      })();
    });

    return () => {
      active = false;
      authUnsub();
      if (cloudUnsub) cloudUnsub();
      if (debounceSyncTimerRef.current) {
        clearTimeout(debounceSyncTimerRef.current);
      }
    };
  }, [persistHolidaySnapshotsSafely, syncForUser]);

  useEffect(() => {
    if (!isHydrated) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    const activeUid = ownerUidRef.current;
    const prevSnapshot = prevPersistedStateRef.current;
    prevPersistedStateRef.current = state;

    enqueueSlotWrite(`state:${activeUid}`, () =>
      saveLocalState(activeUid, prevSnapshot, state),
    )
      .then(async (enriched) => {
        if (ownerUidRef.current !== activeUid) return;
        prevPersistedStateRef.current = enriched;
        await refreshSyncCounters(activeUid, enriched);
        if (activeUid !== LOCAL_OWNER_UID && isOnlineRef.current) {
          scheduleDebouncedSync(activeUid);
        }
      })
      .catch((err) => {
        console.warn("Failed to persist AttendanceOS local state:", err);
      });
  }, [state, isHydrated, refreshSyncCounters, scheduleDebouncedSync]);

  useEffect(() => {
    if (typeof AppState?.addEventListener !== "function") return;
    let active = true;
    const sub = AppState.addEventListener("change", (nextState) => {
      if (!active || nextState !== "active") return;
      const current = getTodayISODate();
      setTodayISO((prev) => (prev === current ? prev : current));

      Network.getNetworkStateAsync()
        .then((net) => {
          if (!active) return;
          const online = isNetworkOnline(net);
          isOnlineRef.current = online;
          setIsOnline(online);
          if (
            online &&
            ownerUidRef.current !== LOCAL_OWNER_UID &&
            Date.now() - lastResumeSyncAtRef.current >= 20_000
          ) {
            lastResumeSyncAtRef.current = Date.now();
            void syncForUser(ownerUidRef.current);
          }
        })
        .catch((err) => {
          if (!active) return;
          console.warn("[Network] Failed to refresh network state on resume:", err);
        });
    });
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, [syncForUser]);

  const updateAndPersist = useCallback(
    (updater: (prev: AppPersistedState) => AppPersistedState) => {
      setState((prev) => updater(prev));
    },
    [],
  );

  const saveProfile = useCallback(
    (input: StudentProfileInput, completeOnboarding = true) => {
      updateAndPersist((prev) => {
        const now = new Date().toISOString();
        const profile: StudentProfile = {
          id: prev.profile?.id ?? "profile-1",
          studentName: input.studentName?.trim() || undefined,
          collegeName: input.collegeName.trim(),
          department: input.department.trim(),
          semester: input.semester.trim(),
          division: input.division.trim(),
          batch: input.batch.trim(),
          academicYear: input.academicYear.trim(),
          defaultTargetPercentage:
            input.defaultTargetPercentage ??
            prev.profile?.defaultTargetPercentage ??
            DEFAULT_ATTENDANCE_TARGET,
          onboardingCompleted: completeOnboarding
            ? true
            : (prev.profile?.onboardingCompleted ?? false),
          createdAt: prev.profile?.createdAt ?? now,
          updatedAt: now,
        };

        const baseSemesters =
          prev.semesters.length > 0
            ? prev.semesters
            : [ensureSemester(prev, profile)];

        const trimmedStart = input.semesterStartDate?.trim();
        const validStartDate =
          trimmedStart && /^\d{4}-\d{2}-\d{2}$/.test(trimmedStart)
            ? trimmedStart
            : undefined;

        const targetSemId = (
          baseSemesters.find((s) => !s.deletedAt && s.isActive) ??
          baseSemesters.find((s) => !s.deletedAt)
        )?.id;

        const semesters = validStartDate
          ? baseSemesters.map((s) =>
              s.id === targetSemId
                ? {
                    ...s,
                    startDate: validStartDate,
                    endDate:
                      s.endDate < validStartDate
                        ? shiftISODate(validStartDate, 150)
                        : s.endDate,
                    updatedAt: now,
                  }
                : s,
            )
          : baseSemesters;

        return {
          ...prev,
          profile,
          semesters,
        };
      });
    },
    [updateAndPersist],
  );

  const updateSettings = useCallback(
    (partial: Partial<AppSettings>) => {
      updateAndPersist((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          ...partial,
          updatedAt: new Date().toISOString(),
        },
      }));
    },
    [updateAndPersist],
  );

  const addManualSlot = useCallback(
    (input: AddSlotInput) => {
      updateAndPersist((prev) => {
        const now = new Date().toISOString();
        const semester = ensureSemester(prev, prev.profile);
        const semesters =
          prev.semesters.length > 0 ? prev.semesters : [semester];

        const codeNorm = input.subjectCode.trim().toUpperCase();
        const nameTrim = input.subjectName.trim();

        let subject =
          (input.subjectId
            ? prev.subjects.find((s) => s.id === input.subjectId)
            : undefined) ??
          prev.subjects.find(
            (s) =>
              (codeNorm && s.code.toUpperCase() === codeNorm) ||
              s.name.toLowerCase() === nameTrim.toLowerCase(),
          );

        const nextSubjects = [...prev.subjects];
        if (!subject) {
          subject = {
            id: makeId("sub"),
            semesterId: semester.id,
            code: codeNorm || nameTrim.slice(0, 6).toUpperCase(),
            name: nameTrim || codeNorm,
            color: SUBJECT_COLORS[nextSubjects.length % SUBJECT_COLORS.length],
            targetPercentage:
              prev.profile?.defaultTargetPercentage ??
              DEFAULT_ATTENDANCE_TARGET,
            instructor: input.faculty?.trim() || undefined,
            createdAt: now,
            updatedAt: now,
          };
          nextSubjects.push(subject);
        }

        const newSlot: TimetableSlot = {
          id: makeId("slot"),
          semesterId: semester.id,
          subjectId: subject.id,
          dayOfWeek: input.dayOfWeek,
          startTime: input.startTime.trim(),
          endTime: input.endTime.trim(),
          room: input.room?.trim() || undefined,
          faculty: input.faculty?.trim() || undefined,
          division: input.division?.trim() || prev.profile?.division,
          batch:
            (input.batch ? normalizeMultiBatchInput(input.batch) ?? undefined : undefined) ||
            (input.slotType === "lab" ? prev.profile?.batch : undefined),
          slotType: input.slotType,
          isVerified: true,
          createdAt: now,
          updatedAt: now,
        };

        return {
          ...prev,
          semesters,
          subjects: nextSubjects,
          slots: [...prev.slots, newSlot],
        };
      });
      emitNotification({
        id: `tt-slot-${input.dayOfWeek}-${input.startTime.trim()}`,
        title:
          input.slotType === "lab"
            ? "Practical Slot Added"
            : "Timetable Updated",
        message: `${input.subjectName.trim() || input.subjectCode.trim().toUpperCase()} (${input.startTime.trim()}–${input.endTime.trim()}) added to timetable.`,
        category: input.slotType === "lab" ? "practical" : "timetable",
        actionRoute: "/(tabs)/timetable",
        priority: "low",
        reNotifyIfChanged: true,
      });
    },
    [emitNotification, updateAndPersist],
  );

  const deleteSlot = useCallback(
    (slotId: string) => {
      updateAndPersist((prev) => ({
        ...prev,
        slots: prev.slots.filter((s) => s.id !== slotId),
      }));
    },
    [updateAndPersist],
  );

  const updateSubjectTarget = useCallback(
    (subjectId: string, targetPercentage: number) => {
      const clamped = Math.min(95, Math.max(50, Math.round(targetPercentage)));
      updateAndPersist((prev) => ({
        ...prev,
        subjects: prev.subjects.map((sub) =>
          sub.id === subjectId
            ? {
                ...sub,
                targetPercentage: clamped,
                updatedAt: new Date().toISOString(),
              }
            : sub,
        ),
      }));
    },
    [updateAndPersist],
  );

  const updateSubjectDetails = useCallback(
    (input: Omit<UpdateSubjectDetailsInput, "nowISO">) => {
      const previewCheck = updateSubjectInState(state, input);
      if (!previewCheck.ok) {
        return { ok: false, error: previewCheck.error };
      }
      updateAndPersist((prev) => updateSubjectInState(prev, input).nextState);
      return { ok: true };
    },
    [state, updateAndPersist],
  );

  const deleteSubject = useCallback(
    (subjectId: string) => {
      updateAndPersist((prev) => {
        const deletedSlotIds = new Set(
          prev.slots
            .filter((s) => s.subjectId === subjectId)
            .map((s) => s.id),
        );
        return {
          ...prev,
          subjects: prev.subjects.filter((s) => s.id !== subjectId),
          slots: prev.slots.filter((s) => s.subjectId !== subjectId),
          attendanceRecords: prev.attendanceRecords.filter(
            (r) => r.subjectId !== subjectId,
          ),
          exceptions: prev.exceptions.filter(
            (ex) =>
              ex.subjectId !== subjectId &&
              (!ex.slotId || !deletedSlotIds.has(ex.slotId)),
          ),
        };
      });
    },
    [updateAndPersist],
  );

  const commitParsedTimetable = useCallback(
    (
      records: readonly ParsedTimetableRecord[],
      replaceExistingOrOptions?: boolean | CommitTimetableOptions,
    ) => {
      const normalizedOpts = normalizeCommitOptions(replaceExistingOrOptions);
      let savedCount = 0;
      let savedVersion = 1;
      let savedEffectiveDate = normalizedOpts.effectiveDate;

      updateAndPersist((prev) => {
        const result = commitTimetableDraftToState(
          prev,
          records,
          replaceExistingOrOptions,
        );
        savedCount = result.savedSlotCount;
        savedVersion = result.versionNumber;
        savedEffectiveDate = result.effectiveDate;
        return result.nextState;
      });
      const countForMsg = savedCount || records.length;
      const versionNote =
        normalizedOpts.mode === "revision" && savedEffectiveDate
          ? ` (v${savedVersion}, effective ${savedEffectiveDate})`
          : "";
      emitNotification({
        id: `tt-import-${getTodayISODate()}`,
        title:
          normalizedOpts.mode === "revision"
            ? "Revised Timetable Saved"
            : "Timetable Updated",
        message: `${countForMsg} verified class slot${countForMsg === 1 ? "" : "s"} saved to your timetable${versionNote}.`,
        category: "timetable",
        actionRoute: "/(tabs)/timetable",
        priority: "normal",
        reNotifyIfChanged: true,
      });
    },
    [emitNotification, updateAndPersist],
  );

  const markAttendance = useCallback(
    (params: {
      dateISO: ISODateString;
      slotId: string;
      subjectId: string;
      status: AttendanceStatus;
      slotType?: SlotType;
      startTime?: string;
      endTime?: string;
      subjectCode?: string;
      subjectName?: string;
    }) => {
      updateAndPersist((prev) => {
        const now = new Date().toISOString();
        const hasPersistedSemester = prev.semesters.some((s) => !s.deletedAt);
        const semester = ensureSemester(prev, prev.profile);
        const nextSemesters = hasPersistedSemester
          ? prev.semesters
          : [...prev.semesters, semester];
        const dedupKey = getAttendanceDedupKey(params.dateISO, params.slotId);
        const wm = attWatermarksRef.current[dedupKey];

        // Find all matching records for (date, slotId) and pick the highest-revision one
        // so duplicate records can never linger or diverge from Today's Schedule.
        let existing: AttendanceRecord | undefined;
        const otherRecords: AttendanceRecord[] = [];
        for (const r of prev.attendanceRecords) {
          if (r.date === params.dateISO && r.slotId === params.slotId) {
            if (
              !existing ||
              (r.revision ?? 1) > (existing.revision ?? 1) ||
              ((r.revision ?? 1) === (existing.revision ?? 1) &&
                (r.updatedAt ?? r.markedAt) >= (existing.updatedAt ?? existing.markedAt))
            ) {
              existing = r;
            }
          } else {
            otherRecords.push(r);
          }
        }

        const detId =
          existing?.id ??
          wm?.id ??
          getDeterministicAttendanceId(
            params.dateISO,
            params.slotId,
            params.subjectCode,
          );

        if (params.status === "NOT_MARKED") {
          if (!existing) return prev;
          const nextRev =
            Math.max(existing.revision ?? 1, wm?.revision ?? 0) + 1;
          attWatermarksRef.current[dedupKey] = {
            id: detId,
            revision: nextRev,
            baseRevision: existing.baseRevision ?? wm?.baseRevision ?? 0,
            lastSyncedRev:
              existing.lastSyncedRev ??
              existing.baseRevision ??
              wm?.lastSyncedRev ??
              0,
            editCount: (existing.editCount ?? wm?.editCount ?? 0) + 1,
            deletedAt: now,
          };
          return {
            ...prev,
            semesters: nextSemesters,
            attendanceRecords: otherRecords,
          };
        }

        const nextRecords = [...otherRecords];
        if (existing) {
          const nextRevision =
            Math.max(
              existing.revision ?? (existing.editCount ?? 0) + 1,
              wm?.revision ?? 0,
            ) + 1;
          const nextEditCount = (existing.editCount ?? 0) + 1;
          const nextSyncedRev =
            existing.lastSyncedRev ?? existing.baseRevision ?? 0;
          const updated: AttendanceRecord = {
            ...existing,
            id: detId,
            semesterId: semester.id,
            subjectId: params.subjectId || existing.subjectId,
            slotType: params.slotType ?? existing.slotType,
            startTime: params.startTime ?? existing.startTime,
            endTime: params.endTime ?? existing.endTime,
            subjectCode: params.subjectCode ?? existing.subjectCode,
            subjectName: params.subjectName ?? existing.subjectName,
            status: params.status,
            updatedAt: now,
            editCount: nextEditCount,
            revision: nextRevision,
            lastSyncedRev: nextSyncedRev,
            syncStatus: "pending",
          };
          delete updated.deletedAt;
          nextRecords.push(updated);
          attWatermarksRef.current[dedupKey] = {
            id: detId,
            revision: nextRevision,
            baseRevision: existing.baseRevision ?? 0,
            lastSyncedRev: nextSyncedRev,
            editCount: nextEditCount,
          };
        } else {
          const nextRev = wm ? Math.max(wm.revision, wm.lastSyncedRev, 1) + 1 : 1;
          const nextEdits = wm ? wm.editCount + 1 : 0;
          const rec: AttendanceRecord = {
            id: detId,
            semesterId: semester.id,
            subjectId: params.subjectId,
            slotId: params.slotId,
            date: params.dateISO,
            status: params.status,
            slotType: params.slotType,
            startTime: params.startTime,
            endTime: params.endTime,
            subjectCode: params.subjectCode,
            subjectName: params.subjectName,
            markedAt: now,
            createdAt: now,
            updatedAt: now,
            editCount: nextEdits,
            revision: nextRev,
            baseRevision: wm?.baseRevision ?? 0,
            lastSyncedRev: wm?.lastSyncedRev ?? 0,
            syncStatus: "pending",
          };
          attWatermarksRef.current[dedupKey] = {
            id: detId,
            revision: nextRev,
            baseRevision: wm?.baseRevision ?? 0,
            lastSyncedRev: wm?.lastSyncedRev ?? 0,
            editCount: nextEdits,
          };
          nextRecords.push(rec);
        }

        return {
          ...prev,
          semesters: nextSemesters,
          attendanceRecords: nextRecords,
        };
      });
      if (params.status !== "NOT_MARKED") {
        const label =
          params.status === "PRESENT"
            ? "Present"
            : params.status === "ABSENT"
              ? "Absent"
              : "No Class / Cancelled";
        const subj = params.subjectCode || params.subjectName || "Class";
        const isLab = params.slotType === "lab";
        emitNotification({
          id: `att-mark-${params.dateISO}-${params.slotId}`,
          title: `${subj} • ${label}`,
          message: `${isLab ? "Practical" : "Theory"} on ${params.dateISO} updated to ${label}.`,
          category: isLab ? "practical" : "attendance",
          actionRoute: "/(tabs)/attendance",
          relatedSubjectId: params.subjectId,
          relatedDate: params.dateISO,
          priority: "low",
          reNotifyIfChanged: true,
        });
      }
    },
    [emitNotification, updateAndPersist],
  );

  const resolveRecordConflict = useCallback(
    async (
      recordKey: string,
      choice: "local" | "remote",
    ): Promise<{ ok: boolean; error?: string }> => {
      const activeUid = ownerUidRef.current;
      const target = conflictsRef.current.find((c) => c.recordKey === recordKey);
      if (!target) {
        return { ok: false, error: "Conflict record is no longer pending." };
      }

      if (activeUid === LOCAL_OWNER_UID || !isFirebaseConfigured()) {
        return {
          ok: false,
          error:
            "Sign in to your Cloud Account to verify and sync this resolution without losing data.",
        };
      }

      if (!isOnlineRef.current) {
        const offlineMsg =
          "You are offline. Reconnect to verify and sync your choice to the cloud. Both versions remain safely preserved.";
        setLastSyncError(offlineMsg);
        return { ok: false, error: offlineMsg };
      }

      setIsSyncing(true);
      setLastSyncError(null);
      try {
        const deviceId = await getInstallDeviceId();
        const nowISO = new Date().toISOString();
        const resolvedRec = resolveConflictChoice({
          conflict: target,
          choice,
          deviceId,
          nowISO,
        });

        const verifiedCloudRec = await syncResolvedConflictRecord(
          activeUid,
          resolvedRec,
        );

        const backup: ConflictResolutionBackup = {
          id: `cbackup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          recordKey,
          chosenSide: choice,
          localRecord: target.localRecord,
          remoteRecord: target.remoteRecord,
          resolvedRecord: verifiedCloudRec,
          resolvedAt: nowISO,
          verifiedInCloud: true,
        };
        await saveConflictResolutionBackup(activeUid, backup);

        const prevSnapshot = await loadLocalState(activeUid);
        const filteredRecords = prevSnapshot.attendanceRecords.filter(
          (r) => getAttendanceDedupKey(r.date, r.slotId) !== recordKey,
        );
        const nextRecords = verifiedCloudRec.deletedAt
          ? filteredRecords
          : [...filteredRecords, verifiedCloudRec];

        const nextSnapshot: AppPersistedState = {
          ...prevSnapshot,
          attendanceRecords: nextRecords,
        };
        const persisted = await saveLocalState(
          activeUid,
          prevSnapshot,
          nextSnapshot,
          { queueOutbox: false },
        );

        await removeUnresolvedConflict(activeUid, recordKey);
        skipNextSaveRef.current = true;
        prevPersistedStateRef.current = persisted;
        setState(persisted);
        setLastSyncedAt(nowISO);
        setConflicts((prev) => prev.filter((c) => c.recordKey !== recordKey));
        setConflictsResolved((prev) => prev + 1);
        await refreshSyncCounters(activeUid);

        return { ok: true };
      } catch (err) {
        if (err instanceof SyncAuthRequiredError) {
          setAuthRequired(true);
        }
        const message =
          err instanceof Error
            ? err.message
            : "Could not verify conflict resolution with Cloud Sync. Both versions have been retained.";
        setLastSyncError(message);
        return { ok: false, error: message };
      } finally {
        if (ownerUidRef.current === activeUid) {
          setIsSyncing(false);
        }
      }
    },
    [refreshSyncCounters],
  );

  const previewHoliday = useCallback(
    (dateISO: ISODateString): HolidayImpactPreview =>
      previewHolidayImpact(stateRef.current, dateISO),
    [],
  );

  const markHoliday = useCallback(
    (dateISO: ISODateString, title = "Academic Holiday") => {
      updateAndPersist((prev) => {
        const res = applyHolidayToState(prev, {
          dateISO,
          title,
          watermarks: attWatermarksRef.current,
          snapshots: holidaySnapshotsRef.current,
        });
        attWatermarksRef.current = res.nextWatermarks;
        persistHolidaySnapshotsSafely(res.nextSnapshots);
        return res.nextState;
      });
      emitNotification({
        id: `holiday-mark-${dateISO}`,
        title: `Holiday Marked: ${title}`,
        message: `All theory and practical classes on ${dateISO} are marked No Class.`,
        category: "timetable",
        actionRoute: "/(tabs)/attendance",
        relatedDate: dateISO,
        priority: "normal",
        reNotifyIfChanged: true,
      });
    },
    [emitNotification, persistHolidaySnapshotsSafely, updateAndPersist],
  );

  const editHoliday = useCallback(
    (holidayId: string, updates: { dateISO?: ISODateString; title: string }) => {
      updateAndPersist((prev) => {
        const res = editHolidayInState(prev, {
          holidayId,
          newDateISO: updates.dateISO,
          newTitle: updates.title,
          watermarks: attWatermarksRef.current,
          snapshots: holidaySnapshotsRef.current,
        });
        attWatermarksRef.current = res.nextWatermarks;
        persistHolidaySnapshotsSafely(res.nextSnapshots);
        return res.nextState;
      });
    },
    [persistHolidaySnapshotsSafely, updateAndPersist],
  );

  const removeHoliday = useCallback(
    (dateISOOrId: string) => {
      updateAndPersist((prev) => {
        const isDate = /^\d{4}-\d{2}-\d{2}$/.test(dateISOOrId);
        const res = removeHolidayFromState(prev, {
          holidayId: isDate ? undefined : dateISOOrId,
          dateISO: isDate ? dateISOOrId : undefined,
          watermarks: attWatermarksRef.current,
          snapshots: holidaySnapshotsRef.current,
        });
        attWatermarksRef.current = res.nextWatermarks;
        persistHolidaySnapshotsSafely(res.nextSnapshots);
        return res.nextState;
      });
      emitNotification({
        id: `holiday-remove-${dateISOOrId}`,
        title: "Holiday Removed",
        message: "Scheduled theory and practical sessions were restored.",
        category: "timetable",
        actionRoute: "/(tabs)/attendance",
        priority: "low",
        reNotifyIfChanged: true,
      });
    },
    [emitNotification, persistHolidaySnapshotsSafely, updateAndPersist],
  );

  const toggleHoliday = useCallback(
    (dateISO: ISODateString, title = "Academic Holiday") => {
      updateAndPersist((prev) => {
        const targetSemester = resolveTargetSemesterForDate(
          prev.semesters,
          dateISO,
          prev.profile,
        );
        const existing = getApplicableHolidayForDate(
          prev.holidays,
          dateISO,
          targetSemester.id,
        );
        if (existing) {
          const res = removeHolidayFromState(prev, {
            holidayId: existing.id,
            dateISO,
            watermarks: attWatermarksRef.current,
            snapshots: holidaySnapshotsRef.current,
          });
          attWatermarksRef.current = res.nextWatermarks;
          persistHolidaySnapshotsSafely(res.nextSnapshots);
          return res.nextState;
        }
        const res = applyHolidayToState(prev, {
          dateISO,
          title,
          watermarks: attWatermarksRef.current,
          snapshots: holidaySnapshotsRef.current,
        });
        attWatermarksRef.current = res.nextWatermarks;
        persistHolidaySnapshotsSafely(res.nextSnapshots);
        return res.nextState;
      });
    },
    [persistHolidaySnapshotsSafely, updateAndPersist],
  );

  const addExtraClass = useCallback(
    (params: {
      dateISO: ISODateString;
      subjectId: string;
      startTime: string;
      endTime: string;
      room?: string;
      slotType?: SlotType;
      reason?: string;
    }) => {
      updateAndPersist((prev) => {
        const now = new Date().toISOString();
        const semester = ensureSemester(prev, prev.profile);
        const ex: TimetableException = {
          id: makeId("ex"),
          semesterId: semester.id,
          date: params.dateISO,
          subjectId: params.subjectId,
          type: "extra",
          newStartTime: params.startTime,
          newEndTime: params.endTime,
          newRoom: params.room?.trim() || undefined,
          slotType: params.slotType ?? "lecture",
          reason: params.reason?.trim() || "Extra Class",
          createdAt: now,
          updatedAt: now,
        };

        return {
          ...prev,
          exceptions: [...prev.exceptions, ex],
        };
      });
    },
    [updateAndPersist],
  );

  const restoreState = useCallback(
    (next: AppPersistedState) => {
      updateAndPersist(() => next);
    },
    [updateAndPersist],
  );

  const resetAllData = useCallback(async () => {
    const activeUid = ownerUidRef.current;
    skipNextSaveRef.current = true;
    prevPersistedStateRef.current = DEFAULT_APP_STATE;
    await clearOwnerLocalData(activeUid, { preserveLegacyArchive: false });
    attWatermarksRef.current = {};
    holidaySnapshotsRef.current = {};
    notificationsRef.current = [];
    notificationPrefsRef.current = DEFAULT_NOTIFICATION_PREFERENCES;
    setNotifications([]);
    setNotificationPreferences(DEFAULT_NOTIFICATION_PREFERENCES);
    setPendingCount(0);
    setFailedPermanentCount(0);
    setConflicts([]);
    setConflictBackups([]);
    setLastSyncedAt(null);
    setLastSyncError(null);
    setState(DEFAULT_APP_STATE);
  }, []);

  const completeAuthTransition = useCallback(
    async (
      user: AuthUserSummary,
      allowProfileSetup = false,
    ): Promise<{ hasCompletedProfile: boolean; syncError: string | null }> => {
      inFlightInteractiveAuthUidRef.current = user.uid;
      ownerUidRef.current = user.uid;
      isHydratedRef.current = false;
      setIsHydrated(false);
      setIsStartupProfileResolved(false);
      skipNextSaveRef.current = true;
      setState(DEFAULT_APP_STATE);
      setAuthUser(user);
      setAuthRequired(false);
      lastSyncErrorRef.current = null;
      setLastSyncError(null);

      await claimLocalDataForUser(user.uid);
      let [current, loadedNotifs, loadedNotifPrefs, watermarks, holSnaps, cachedLastSync] =
        await Promise.all([
          loadLocalState(user.uid),
          loadUserNotifications(user.uid),
          loadNotificationPreferences(user.uid),
          loadAttendanceWatermarks(user.uid),
          loadHolidaySnapshots(user.uid),
          getLastSyncTimestamp(user.uid),
        ]);
      attWatermarksRef.current = watermarks;
      holidaySnapshotsRef.current = holSnaps;
      notificationsRef.current = loadedNotifs;
      notificationPrefsRef.current = loadedNotifPrefs;
      setNotifications(loadedNotifs);
      setNotificationPreferences(loadedNotifPrefs);
      setLastSyncedAt(cachedLastSync);

      let syncError: string | null = null;
      let profileResolved =
        Boolean(current.profile?.onboardingCompleted) || !isOnlineRef.current;

      if (isOnlineRef.current && isFirebaseConfigured()) {
        setIsSyncing(true);
        try {
          const res = await syncWithFirestore(user.uid, {
            forceFullPull: true,
          });
          current = res.mergedState;
          profileResolved = true;
          setLastSyncedAt(res.syncedAt);
          setConflicts(res.unresolvedConflicts.filter(isTrueDivergentConflict));
          if (res.conflictsResolved > 0) {
            setConflictsResolved((prev) => prev + res.conflictsResolved);
          }
          lastSyncErrorRef.current = null;
          setLastSyncError(null);
        } catch (err) {
          if (err instanceof SyncAuthRequiredError) {
            setAuthRequired(true);
          }
          syncError =
            err instanceof Error
              ? err.message
              : "Cloud sync will retry automatically.";
          lastSyncErrorRef.current = syncError;
          setLastSyncError(syncError);
        } finally {
          setIsSyncing(false);
        }
      }

      skipNextSaveRef.current = true;
      prevPersistedStateRef.current = current;
      setState(current);
      setIsStartupProfileResolved(profileResolved || allowProfileSetup);
      hasInitialAuthSettledRef.current = true;
      isHydratedRef.current = true;
      setIsHydrated(true);
      const postAuthCounters = await refreshSyncCounters(user.uid, current);
      if (!syncError && postAuthCounters.lastOutboxError && postAuthCounters.pendingCount > 0) {
        lastSyncErrorRef.current = postAuthCounters.lastOutboxError;
        setLastSyncError(postAuthCounters.lastOutboxError);
      }
      emitNotification({
        id: `sec-auth-${user.uid}-${getTodayISODate()}`,
        title: allowProfileSetup ? "Account Created" : "Signed In to Cloud Sync",
        message: `Signed in as ${user.email || "Student"}. Cloud backup and cross-device sync are active.`,
        category: "security",
        actionRoute: "/(tabs)/profile",
        priority: "normal",
      });

      return {
        hasCompletedProfile: Boolean(current.profile?.onboardingCompleted),
        syncError,
      };
    },
    [emitNotification, refreshSyncCounters],
  );

  const signInCloud = useCallback(
    async (email: string, password: string) => {
      explicitSignOutRef.current = false;
      inFlightInteractiveAuthUidRef.current = "__pending__";
      try {
        const user = await signInWithEmail(email, password);
        return await completeAuthTransition(user);
      } finally {
        inFlightInteractiveAuthUidRef.current = null;
      }
    },
    [completeAuthTransition],
  );

  const signUpCloud = useCallback(
    async (email: string, password: string) => {
      explicitSignOutRef.current = false;
      inFlightInteractiveAuthUidRef.current = "__pending__";
      try {
        const user = await signUpWithEmail(email, password);
        return await completeAuthTransition(user, true);
      } finally {
        inFlightInteractiveAuthUidRef.current = null;
      }
    },
    [completeAuthTransition],
  );

  const sendCloudPasswordReset = useCallback(async (email: string) => {
    await sendPasswordReset(email);
    emitNotification({
      id: `sec-reset-${getTodayISODate()}`,
      title: "Password Reset Email Sent",
      message: `Password reset instructions were sent to ${email}.`,
      category: "security",
      actionRoute: "/(tabs)/profile",
      priority: "normal",
      reNotifyIfChanged: true,
    });
  }, [emitNotification]);

  const retryHydration = useCallback(async () => {
    const activeUid = ownerUidRef.current;
    setStorageError(null);
    isHydratedRef.current = false;
    setIsHydrated(false);
    try {
      if (activeUid !== LOCAL_OWNER_UID) {
        await claimLocalDataForUser(activeUid);
      }
      const [loaded, lastSync, outbox, unresolved, backups, watermarks, holSnaps, storedTheme, loadedNotifs, loadedNotifPrefs] =
        await Promise.all([
          loadLocalState(activeUid),
          getLastSyncTimestamp(activeUid),
          loadOutboxItems(activeUid),
          loadUnresolvedConflicts(activeUid),
          loadConflictBackups(activeUid),
          loadAttendanceWatermarks(activeUid),
          loadHolidaySnapshots(activeUid),
          loadThemePreference(),
          loadUserNotifications(activeUid),
          loadNotificationPreferences(activeUid),
        ]);
      attWatermarksRef.current = watermarks;
      notificationsRef.current = loadedNotifs;
      notificationPrefsRef.current = loadedNotifPrefs;
      setNotifications(loadedNotifs);
      setNotificationPreferences(loadedNotifPrefs);
      holidaySnapshotsRef.current = holSnaps;
      skipNextSaveRef.current = true;
      prevPersistedStateRef.current = loaded;
      setState(loaded);
      setThemePreferenceState(storedTheme ?? loaded.settings.theme ?? "light");
      setLastSyncedAt(lastSync);
      const willSyncOnRetry = Boolean(
        activeUid !== LOCAL_OWNER_UID && isOnlineRef.current && isFirebaseConfigured(),
      );
      setIsStartupProfileResolved(
        !willSyncOnRetry || Boolean(loaded.profile?.onboardingCompleted),
      );
      const ownerCounters = computeSyncCounters(outbox, loaded);
      pendingCountRef.current = ownerCounters.pendingCount;
      setPendingCount(ownerCounters.pendingCount);
      setFailedPermanentCount(ownerCounters.failedPermanentCount);
      const firstOwnerErr =
        outbox.find((i) => i.status === "failed_permanent" && Boolean(i.lastError)) ??
        outbox.find((i) => Boolean(i.lastError));
      if (firstOwnerErr?.lastError) {
        lastSyncErrorRef.current = firstOwnerErr.lastError;
        setLastSyncError(firstOwnerErr.lastError);
      }
      setConflicts(unresolved.filter(isTrueDivergentConflict));
      setConflictBackups(backups);
      hasInitialAuthSettledRef.current = true;
      isHydratedRef.current = true;
      setIsHydrated(true);
      if (willSyncOnRetry) {
        void syncForUser(activeUid, { forceFullPull: true });
      }
    } catch (err) {
      setStorageError(
        err instanceof Error
          ? err.message
          : "Local database could not be initialized on this device.",
      );
      hasInitialAuthSettledRef.current = true;
      isHydratedRef.current = true;
      setIsHydrated(true);
    }
  }, [syncForUser]);

  const signOutCloud = useCallback(async () => {
    explicitSignOutRef.current = true;
    const activeUid = ownerUidRef.current;
    if (
      activeUid !== LOCAL_OWNER_UID &&
      isOnlineRef.current &&
      isFirebaseConfigured()
    ) {
      await unregisterDevicePushToken(activeUid);
      await unregisterBackgroundSyncAsync();
      try {
        await flushOutboxToFirestore(activeUid);
      } catch (err) {
        console.warn('[Auth] Outbox flush deferred across sign-out; pending records preserved locally:', err);
      }
    }
    await signOutCurrentUser();
  }, []);

  const checkForAppUpdate = useCallback(
    async (manual = true) => {
      if (manual) {
        dismissedReleaseIdRef.current = null;
        setOtaUpdate((prev) => ({ ...prev, status: "checking", errorMessage: null }));
      }
      const patch = await checkForOtaUpdate({
        manual,
        lastCheckedAt: otaUpdateRef.current.lastCheckedAt,
      });
      if (Object.keys(patch).length === 0) return;

      setOtaUpdate((prev) => ({ ...prev, ...patch }));
      if (patch.status === "available") {
        const note = patch.releaseNote ?? otaUpdateRef.current.releaseNote;
        emitNotification({
          id: `ota-update-${note.releaseId}`,
          title: "A New AttendanceOS Update Is Available!",
          message: `${note.releaseLabel} — ${note.notes[0] ?? "Tap to update now."}`,
          category: "updates",
          actionRoute: "/(tabs)/profile",
          priority: "high",
          reNotifyIfChanged: true,
        });
        if (manual || dismissedReleaseIdRef.current !== note.releaseId) {
          setUpdateModalVisible(true);
        }
      }
    },
    [emitNotification],
  );

  const downloadAppUpdate = useCallback(async () => {
    setOtaUpdate((prev) => ({ ...prev, status: "downloading", errorMessage: null }));
    const patch = await downloadOtaUpdate();
    setOtaUpdate((prev) => ({ ...prev, ...patch }));
  }, []);

  const applyAppUpdate = useCallback(async () => {
    return applyOtaUpdateSafely(
      {
        isSyncing,
        pendingCount: pendingCountRef.current,
      },
      { allowWithPendingQueue: true },
    );
  }, [isSyncing]);

  useEffect(() => {
    if (!isHydrated) return;
    let active = true;
    void checkForOtaUpdate({
      manual: false,
      lastCheckedAt: null,
    }).then((patch) => {
      if (!active || Object.keys(patch).length === 0) return;
      setOtaUpdate((prev) => ({ ...prev, ...patch }));
      if (patch.status === "available") {
        const note = patch.releaseNote ?? otaUpdateRef.current.releaseNote;
        emitNotification({
          id: `ota-update-${note.releaseId}`,
          title: "A New AttendanceOS Update Is Available!",
          message: `${note.releaseLabel} — ${note.notes[0] ?? "Tap to update now."}`,
          category: "updates",
          actionRoute: "/(tabs)/profile",
          priority: "high",
          reNotifyIfChanged: true,
        });
        if (dismissedReleaseIdRef.current !== note.releaseId) {
          setUpdateModalVisible(true);
        }
      }
    });
    return () => {
      active = false;
    };
  }, [isHydrated, emitNotification]);

  useEffect(() => {
    if (!isHydrated) return;
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        void checkForAppUpdate(false);
      }
    });
    return () => {
      sub.remove();
    };
  }, [isHydrated, checkForAppUpdate]);

  useEffect(() => {
    if (!isHydrated) return;
    return subscribeToReleaseNotificationTaps(() => {
      setUpdateModalVisible(true);
      void checkForAppUpdate(true);
    });
  }, [isHydrated, checkForAppUpdate]);

  useEffect(() => {
    if (!isHydrated || !authUser?.uid || !isOnline || !isFirebaseConfigured()) return;
    void registerForReleasePushNotifications({
      userId: authUser.uid,
      enabledByPreference: notificationPreferences.appAnnouncements,
    });
  }, [
    isHydrated,
    authUser?.uid,
    isOnline,
    notificationPreferences.appAnnouncements,
  ]);

  useEffect(() => {
    if (!isHydrated || !authUser?.uid || !isFirebaseConfigured()) return;
    void registerBackgroundSyncAsync();
  }, [isHydrated, authUser?.uid]);

  useEffect(() => {
    if (!isHydrated || !authUser?.uid || !isFirebaseConfigured()) return;
    const uid = authUser.uid;

    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      if (ownerUidRef.current !== uid || !isOnlineRef.current) return;
      if (
        shouldSyncOnForegroundResume(
          lastSyncedAtRef.current,
          pendingCountRef.current,
        )
      ) {
        void syncForUser(uid);
      }
    });

    const periodicTimer = setInterval(() => {
      if (ownerUidRef.current === uid && isOnlineRef.current) {
        void syncForUser(uid);
      }
    }, AUTO_SYNC_INTERVAL_MS);

    return () => {
      appStateSub.remove();
      clearInterval(periodicTimer);
    };
  }, [isHydrated, authUser?.uid, syncForUser]);

  const deleteCloudAccount = useCallback(async (password: string) => {
    const activeUid = ownerUidRef.current;
    if (activeUid === LOCAL_OWNER_UID || !isFirebaseConfigured()) {
      throw new Error("No cloud account is currently signed in.");
    }
    if (!isOnlineRef.current) {
      throw new Error("Deleting your cloud account requires an active internet connection.");
    }
    if (debounceSyncTimerRef.current) {
      clearTimeout(debounceSyncTimerRef.current);
      debounceSyncTimerRef.current = null;
    }

    await reauthenticateCurrentUser(password);
    await deleteAllUserCloudData(activeUid);
    await deleteCurrentAuthUser();

    skipNextSaveRef.current = true;
    prevPersistedStateRef.current = DEFAULT_APP_STATE;
    await clearOwnerLocalData(activeUid, { preserveLegacyArchive: false });
    attWatermarksRef.current = {};
    holidaySnapshotsRef.current = {};
    notificationsRef.current = [];
    notificationPrefsRef.current = DEFAULT_NOTIFICATION_PREFERENCES;
    setNotifications([]);
    setNotificationPreferences(DEFAULT_NOTIFICATION_PREFERENCES);
    setPendingCount(0);
    setFailedPermanentCount(0);
    setConflicts([]);
    setConflictBackups([]);
    setLastSyncedAt(null);
    lastSyncErrorRef.current = null;
    setLastSyncError(null);
    setAuthRequired(false);
    setState(DEFAULT_APP_STATE);
  }, []);

  const activeSemester = useMemo(
    () =>
      state.semesters.find((s) => !s.deletedAt && s.isActive) ??
      state.semesters.find((s) => !s.deletedAt) ??
      null,
    [state.semesters],
  );

  const resolvedTheme = themePreference;

  const defaultTarget =
    state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;

  const overallReport = useMemo(() => {
    const activeSemId = activeSemester?.id;
    const scopedSubjects = state.subjects.filter(
      (s) => !s.deletedAt && (!activeSemId || s.semesterId === activeSemId),
    );
    const scopedSlots = state.slots.filter(
      (s) => !s.deletedAt && (!activeSemId || !s.semesterId || s.semesterId === activeSemId),
    );
    const scopedSlotIds = new Set(scopedSlots.map((s) => s.id));
    const scopedRecords = state.attendanceRecords.filter(
      (r) =>
        !r.deletedAt &&
        (!activeSemId ||
          r.semesterId === activeSemId ||
          scopedSlotIds.has(r.slotId)),
    );
    const anchorISO =
      activeSemester?.endDate && activeSemester.endDate < todayISO
        ? activeSemester.endDate
        : todayISO;
    const sessions = buildEngineSessionsFromSchedule({
      attendanceRecords: scopedRecords,
      slots: scopedSlots,
      subjects: scopedSubjects,
      semesters: state.semesters,
      holidays: state.holidays,
      exceptions: state.exceptions,
      anchorDateISO: anchorISO,
      lookbackDays: computeSemesterLookbackDays(anchorISO, activeSemester?.startDate),
      semesterStartDate: activeSemester?.startDate,
      filters: {
        division: state.profile?.division,
        batch: state.profile?.batch,
      },
    });

    return calculateOverallAttendanceReport({
      sessions,
      subjects: scopedSubjects,
      defaultTargetPercentage: defaultTarget,
    });
  }, [
    todayISO,
    state.attendanceRecords,
    state.slots,
    state.subjects,
    state.semesters,
    state.holidays,
    state.exceptions,
    state.profile?.division,
    state.profile?.batch,
    activeSemester,
    defaultTarget,
  ]);

  const warnings = useMemo(() => {
    if (!state.settings.lowAttendanceAlerts) return [];
    return buildAttendanceWarnings(overallReport, defaultTarget);
  }, [overallReport, defaultTarget, state.settings.lowAttendanceAlerts]);

  useEffect(() => {
    if (!isHydrated) return;
    if (state.slots.length === 0 && overallReport.subjects.length === 0) return;

    const nowDate = new Date();
    const todaySchedule = buildDailySchedule({
      targetDate: parseISODateLocal(todayISO),
      todayDate: nowDate,
      slots: state.slots,
      semesters: state.semesters,
      subjects: state.subjects,
      holidays: state.holidays,
      exceptions: state.exceptions,
      attendanceRecords: state.attendanceRecords,
      filters: {
        division: state.profile?.division,
        batch: state.profile?.batch,
      },
    });

    const evalRes = evaluateGenuineNotifications({
      existing: notificationsRef.current,
      userId: ownerUid,
      todayISO,
      todaySchedule,
      overallReport,
      attendanceRecords: state.attendanceRecords,
      prefs: notificationPreferences,
      nowISO: nowDate.toISOString(),
    });
    if (evalRes.changed) {
      setNotificationsStateAndPersist(ownerUid, evalRes.next);
    }
  }, [
    isHydrated,
    ownerUid,
    todayISO,
    state.slots,
    state.semesters,
    state.subjects,
    state.holidays,
    state.exceptions,
    state.attendanceRecords,
    state.profile?.division,
    state.profile?.batch,
    overallReport,
    notificationPreferences,
    setNotificationsStateAndPersist,
  ]);

  const unreadNotificationCount = useMemo(
    () => countUnreadNotifications(notifications),
    [notifications],
  );

  const syncStatus = useMemo<SyncStatusSnapshot>(() => {
    const status: SyncStatusSnapshot["status"] = !authUser
      ? "local-only"
      : authRequired
        ? "auth-required"
        : isSyncing
          ? "syncing"
          : !isOnline
            ? "offline"
            : lastSyncError || failedPermanentCount > 0
              ? "error"
              : pendingCount > 0
                ? "syncing"
                : "synced";

    return {
      status,
      userId: authUser?.uid ?? null,
      userEmail: authUser?.email ?? null,
      isOnline,
      pendingCount,
      failedPermanentCount,
      unresolvedConflictsCount: conflicts.length,
      lastSyncedAt,
      nextAutoSyncAt: authUser ? computeNextAutoSyncAt(lastSyncedAt, pendingCount) : null,
      conflictsResolved,
      lastError: lastSyncError,
    };
  }, [
    authUser,
    authRequired,
    isSyncing,
    isOnline,
    lastSyncError,
    pendingCount,
    failedPermanentCount,
    conflicts.length,
    lastSyncedAt,
    conflictsResolved,
  ]);

  const firebaseAvailable = isFirebaseConfigured();

  const dataValue = useMemo<AttendanceDataContextValue>(
    () => ({
      isHydrated,
      isStartupProfileResolved,
      storageError,
      resolvedTheme,
      todayISO,
      state,
      activeSemester,
      overallReport,
      warnings,
      isFirebaseAvailable: firebaseAvailable,
    }),
    [
      isHydrated,
      isStartupProfileResolved,
      storageError,
      resolvedTheme,
      todayISO,
      state,
      activeSemester,
      overallReport,
      warnings,
      firebaseAvailable,
    ],
  );

  const syncValue = useMemo<AttendanceSyncContextValue>(
    () => ({
      syncStatus,
      conflicts,
      conflictBackups,
      isFirebaseAvailable: firebaseAvailable,
    }),
    [syncStatus, conflicts, conflictBackups, firebaseAvailable],
  );

  const notificationsValue = useMemo<AttendanceNotificationsContextValue>(
    () => ({
      notifications,
      unreadNotificationCount,
      notificationPreferences,
      otaUpdate,
      updateModalVisible,
    }),
    [
      notifications,
      unreadNotificationCount,
      notificationPreferences,
      otaUpdate,
      updateModalVisible,
    ],
  );

  const actionsValue = useMemo<AttendanceActionsContextValue>(
    () => ({
      setThemePreference,
      markNotificationAsRead,
      markAllNotificationsAsRead,
      deleteNotification,
      clearNotifications,
      updateNotificationPreferences,
      emitNotification,
      saveProfile,
      updateSettings,
      addManualSlot,
      deleteSlot,
      updateSubjectTarget,
      updateSubjectDetails,
      deleteSubject,
      commitParsedTimetable,
      markAttendance,
      previewHoliday,
      markHoliday,
      editHoliday,
      removeHoliday,
      toggleHoliday,
      addExtraClass,
      restoreState,
      resetAllData,
      signInCloud,
      signUpCloud,
      sendCloudPasswordReset,
      signOutCloud,
      deleteCloudAccount,
      syncNow,
      retryFailedSync,
      retryHydration,
      resolveRecordConflict,
      checkForAppUpdate,
      downloadAppUpdate,
      applyAppUpdate,
      setUpdateModalVisible,
    }),
    [
      setThemePreference,
      markNotificationAsRead,
      markAllNotificationsAsRead,
      deleteNotification,
      clearNotifications,
      updateNotificationPreferences,
      emitNotification,
      saveProfile,
      updateSettings,
      addManualSlot,
      deleteSlot,
      updateSubjectTarget,
      updateSubjectDetails,
      deleteSubject,
      commitParsedTimetable,
      markAttendance,
      previewHoliday,
      markHoliday,
      editHoliday,
      removeHoliday,
      toggleHoliday,
      addExtraClass,
      restoreState,
      resetAllData,
      signInCloud,
      signUpCloud,
      sendCloudPasswordReset,
      signOutCloud,
      deleteCloudAccount,
      syncNow,
      retryFailedSync,
      retryHydration,
      resolveRecordConflict,
      checkForAppUpdate,
      downloadAppUpdate,
      applyAppUpdate,
      setUpdateModalVisible,
    ],
  );

  const value = useMemo<AttendanceContextValue>(
    () => ({
      ...dataValue,
      ...syncValue,
      ...notificationsValue,
      ...actionsValue,
    }),
    [dataValue, syncValue, notificationsValue, actionsValue],
  );

  return (
    <ThemeModeContext.Provider value={resolvedTheme}>
      <AttendanceActionsContext.Provider value={actionsValue}>
        <AttendanceDataContext.Provider value={dataValue}>
          <AttendanceSyncContext.Provider value={syncValue}>
            <AttendanceNotificationsContext.Provider value={notificationsValue}>
              <AttendanceContext.Provider value={value}>
                {children}
              </AttendanceContext.Provider>
            </AttendanceNotificationsContext.Provider>
          </AttendanceSyncContext.Provider>
        </AttendanceDataContext.Provider>
      </AttendanceActionsContext.Provider>
    </ThemeModeContext.Provider>
  );
}

export function useAttendanceData(): AttendanceDataContextValue {
  const ctx = useContext(AttendanceDataContext);
  if (!ctx) {
    throw new Error("useAttendanceData must be used within AttendanceProvider");
  }
  return ctx;
}

export function useAttendanceSync(): AttendanceSyncContextValue {
  const ctx = useContext(AttendanceSyncContext);
  if (!ctx) {
    throw new Error("useAttendanceSync must be used within AttendanceProvider");
  }
  return ctx;
}

export function useAttendanceNotifications(): AttendanceNotificationsContextValue {
  const ctx = useContext(AttendanceNotificationsContext);
  if (!ctx) {
    throw new Error("useAttendanceNotifications must be used within AttendanceProvider");
  }
  return ctx;
}

export function useAttendanceActions(): AttendanceActionsContextValue {
  const ctx = useContext(AttendanceActionsContext);
  if (!ctx) {
    throw new Error("useAttendanceActions must be used within AttendanceProvider");
  }
  return ctx;
}

export function useAttendance(): AttendanceContextValue {
  const ctx = useContext(AttendanceContext);
  if (!ctx) {
    throw new Error("useAttendance must be used within AttendanceProvider");
  }
  return ctx;
}
