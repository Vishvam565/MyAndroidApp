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
  sendPasswordReset,
  signInWithEmail,
  signOutCurrentUser,
  signUpWithEmail,
  subscribeToAuthState,
  type AuthUserSummary,
} from "@/services/authService";
import {
  flushOutboxToFirestore,
  subscribeToUserCloudUpdates,
  SyncAuthRequiredError,
  syncResolvedConflictRecord,
  syncWithFirestore,
} from "@/services/firestoreSyncService";
import {
  claimLocalDataForUser,
  clearOwnerLocalData,
  enqueueSlotWrite,
  getInstallDeviceId,
  getLastSyncTimestamp,
  loadAttendanceWatermarks,
  loadConflictBackups,
  loadHolidaySnapshots,
  loadLocalState,
  loadOutboxItems,
  loadUnresolvedConflicts,
  loadThemePreference,
  LOCAL_OWNER_UID,
  removeUnresolvedConflict,
  requeueFailedOutboxItems,
  saveConflictResolutionBackup,
  saveHolidaySnapshots,
  saveLocalState,
  saveThemePreference,
} from "@/services/localDb";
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
  AppPersistedState,
  AppSettings,
  AttendanceRecord,
  AttendanceStatus,
  ConflictResolutionBackup,
  DayOfWeek,
  ISODateString,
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
  type OverallAttendanceReport,
} from "@/utils/attendanceCalculationEngine";
import {
  buildAttendanceWarnings,
  type AttendanceWarningItem,
} from "@/utils/attendanceWarnings";
import { getTodayISODate, shiftISODate } from "@/utils/date";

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

interface AttendanceContextValue {
  isHydrated: boolean;
  isStartupProfileResolved: boolean;
  storageError: string | null;
  resolvedTheme: "light" | "dark";
  setThemePreference: (preference: ThemePreference) => void;
  state: AppPersistedState;
  activeSemester: Semester | null;
  overallReport: OverallAttendanceReport;
  warnings: AttendanceWarningItem[];
  syncStatus: SyncStatusSnapshot;
  conflicts: RecordConflictItem[];
  conflictBackups: ConflictResolutionBackup[];
  isFirebaseAvailable: boolean;
  saveProfile: (
    input: StudentProfileInput,
    completeOnboarding?: boolean,
  ) => void;
  updateSettings: (partial: Partial<AppSettings>) => void;
  addManualSlot: (input: AddSlotInput) => void;
  deleteSlot: (slotId: string) => void;
  updateSubjectTarget: (subjectId: string, targetPercentage: number) => void;
  deleteSubject: (subjectId: string) => void;
  commitParsedTimetable: (
    records: readonly ParsedTimetableRecord[],
    replaceExisting: boolean,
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
}

const AttendanceContext = createContext<AttendanceContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function ensureSemester(
  state: AppPersistedState,
  profile: StudentProfile | null,
): Semester {
  const existing =
    state.semesters.find((s) => s.isActive) ?? state.semesters[0];
  if (existing) return existing;

  const now = new Date().toISOString();
  const todayISO = getTodayISODate();
  return {
    id: makeId("sem"),
    name: profile
      ? `${profile.semester} • ${profile.academicYear}`
      : "Current Semester",
    startDate: shiftISODate(todayISO, -45),
    endDate: shiftISODate(todayISO, 105),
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
  const [conflicts, setConflicts] = useState<RecordConflictItem[]>([]);
  const [conflictBackups, setConflictBackups] = useState<ConflictResolutionBackup[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [conflictsResolved, setConflictsResolved] = useState(0);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);

  const skipNextSaveRef = useRef(true);
  const prevPersistedStateRef = useRef<AppPersistedState>(DEFAULT_APP_STATE);
  const ownerUidRef = useRef<string>(LOCAL_OWNER_UID);
  const isOnlineRef = useRef<boolean>(true);
  const debounceSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const inFlightInteractiveAuthUidRef = useRef<string | null>(null);
  const attWatermarksRef = useRef<Record<string, AttendanceWatermarkEntry>>({});
  const holidaySnapshotsRef = useRef<Record<string, HolidayAttendanceSnapshot>>({});

  const ownerUid = authUser?.uid ?? LOCAL_OWNER_UID;

  const setThemePreference = useCallback((preference: ThemePreference) => {
    setThemePreferenceState(preference);
    void saveThemePreference(preference).catch((err) => {
      console.warn("Failed to persist AttendanceOS theme preference:", err);
    });
  }, []);

  useEffect(() => {
    ownerUidRef.current = ownerUid;
    isOnlineRef.current = isOnline;
  }, [ownerUid, isOnline]);

  const refreshSyncCounters = useCallback(async (uid: string) => {
    if (uid === LOCAL_OWNER_UID) {
      setPendingCount(0);
      setFailedPermanentCount(0);
      setConflicts([]);
      setConflictBackups([]);
      return;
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
    setPendingCount(
      items.filter((i) => i.status !== "failed_permanent").length,
    );
    setFailedPermanentCount(
      items.filter((i) => i.status === "failed_permanent").length,
    );
    setConflicts(unresolved.filter(isTrueDivergentConflict));
    setConflictBackups(backups);
  }, []);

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
      options: { forceFullPull?: boolean; includeExhausted?: boolean } = {},
    ) => {
      if (uid === LOCAL_OWNER_UID || !isFirebaseConfigured()) return;
      if (!isOnlineRef.current) {
        await refreshSyncCounters(uid);
        return;
      }

      setIsSyncing(true);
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
          skipNextSaveRef.current = true;
          prevPersistedStateRef.current = res.mergedState;
          setState(res.mergedState);
        }
        setIsStartupProfileResolved(true);
        setLastSyncedAt(res.syncedAt);
        setConflicts(res.unresolvedConflicts.filter(isTrueDivergentConflict));
        if (res.conflictsResolved > 0) {
          setConflictsResolved((prev) => prev + res.conflictsResolved);
        }
        await refreshSyncCounters(uid);
      } catch (err) {
        if (ownerUidRef.current !== uid) return;
        if (err instanceof SyncAuthRequiredError) {
          setAuthRequired(true);
        }
        setLastSyncError(
          err instanceof Error ? err.message : "Cloud sync failed.",
        );
        setIsStartupProfileResolved(false);
        await refreshSyncCounters(uid);
      } finally {
        if (ownerUidRef.current === uid) {
          setIsSyncing(false);
        }
      }
    },
    [persistHolidaySnapshotsSafely, refreshSyncCounters],
  );

  const syncNow = useCallback(
    async (
      options: { forceFullPull?: boolean; includeExhausted?: boolean } = {},
    ) => {
      const uid = ownerUidRef.current;
      if (uid === LOCAL_OWNER_UID) return;
      await syncForUser(uid, options);
    },
    [syncForUser],
  );

  const retryFailedSync = useCallback(async () => {
    const uid = ownerUidRef.current;
    if (uid === LOCAL_OWNER_UID) return;
    await requeueFailedOutboxItems(uid);
    await refreshSyncCounters(uid);
    await syncForUser(uid, { includeExhausted: true });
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
        setIsOnline(online);
      })
      .catch(() => {});

    const sub = Network.addNetworkStateListener((net) => {
      const online = isNetworkOnline(net);
      const wasOffline = !isOnlineRef.current;
      isOnlineRef.current = online;
      setIsOnline(online);
      if (online && wasOffline && ownerUidRef.current !== LOCAL_OWNER_UID) {
        void syncForUser(ownerUidRef.current, { includeExhausted: true });
      }
    });

    return () => {
      active = false;
      sub.remove();
    };
  }, [syncForUser]);

  useEffect(() => {
    let active = true;
    let cloudUnsub: (() => void) | null = null;

    const authUnsub = subscribeToAuthState((user) => {
      void (async () => {
        if (cloudUnsub) {
          cloudUnsub();
          cloudUnsub = null;
        }
        if (debounceSyncTimerRef.current) {
          clearTimeout(debounceSyncTimerRef.current);
          debounceSyncTimerRef.current = null;
        }

        const nextUid = user?.uid ?? LOCAL_OWNER_UID;
        const handledInteractively =
          user !== null && inFlightInteractiveAuthUidRef.current === user.uid;
        // Stop rendering the previous owner's cache while the next owner's
        // cache is being restored. This also keeps the persistence effect from
        // writing the cleared transition state to either account.
        if (!handledInteractively) {
          setIsHydrated(false);
          setIsStartupProfileResolved(!user);
          skipNextSaveRef.current = true;
          setState(DEFAULT_APP_STATE);
        }
        ownerUidRef.current = nextUid;
        setAuthUser(user);
        setAuthRequired(false);

        if (user && isFirebaseConfigured()) {
          cloudUnsub = subscribeToUserCloudUpdates(user.uid, () => {
            if (ownerUidRef.current === user.uid && isOnlineRef.current) {
              void syncForUser(user.uid);
            }
          });
        }

        if (handledInteractively) {
          inFlightInteractiveAuthUidRef.current = null;
          return;
        }

        setLastSyncError(null);
        setStorageError(null);
        try {
          if (user) {
            await claimLocalDataForUser(user.uid);
          }

          const [loaded, lastSync, outbox, unresolved, backups, watermarks, holSnaps, storedTheme] =
            await Promise.all([
              loadLocalState(nextUid),
              getLastSyncTimestamp(nextUid),
              loadOutboxItems(nextUid),
              loadUnresolvedConflicts(nextUid),
              loadConflictBackups(nextUid),
              loadAttendanceWatermarks(nextUid),
              loadHolidaySnapshots(nextUid),
              loadThemePreference(),
            ]);

          if (!active) return;
          attWatermarksRef.current = watermarks;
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
          setIsStartupProfileResolved(
            !user || Boolean(loaded.profile?.onboardingCompleted),
          );
          setThemePreferenceState(
            storedTheme ?? loaded.settings.theme ?? "light",
          );
          setLastSyncedAt(lastSync);
          setPendingCount(
            outbox.filter((i) => i.status !== "failed_permanent").length,
          );
          setFailedPermanentCount(
            outbox.filter((i) => i.status === "failed_permanent").length,
          );
          setConflicts(unresolved.filter(isTrueDivergentConflict));
          setConflictBackups(backups);
          setIsHydrated(true);

          if (user && isFirebaseConfigured() && isOnlineRef.current) {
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
        await refreshSyncCounters(activeUid);
        if (activeUid !== LOCAL_OWNER_UID && isOnlineRef.current) {
          scheduleDebouncedSync(activeUid);
        }
      })
      .catch((err) => {
        console.warn("Failed to persist AttendanceOS local state:", err);
      });
  }, [state, isHydrated, refreshSyncCounters, scheduleDebouncedSync]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        const current = getTodayISODate();
        setTodayISO((prev) => (prev === current ? prev : current));

        Network.getNetworkStateAsync()
          .then((net) => {
            const online = isNetworkOnline(net);
            isOnlineRef.current = online;
            setIsOnline(online);
            if (online && ownerUidRef.current !== LOCAL_OWNER_UID) {
              void syncForUser(ownerUidRef.current);
            }
          })
          .catch(() => {});
      }
    });
    return () => sub.remove();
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

        const semesters =
          prev.semesters.length > 0
            ? prev.semesters
            : [ensureSemester(prev, profile)];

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
            input.batch?.trim() ||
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
    },
    [updateAndPersist],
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
    (records: readonly ParsedTimetableRecord[], replaceExisting: boolean) => {
      updateAndPersist((prev) => {
        const now = new Date().toISOString();
        const semester = ensureSemester(prev, prev.profile);
        const semesters =
          prev.semesters.length > 0 ? prev.semesters : [semester];

        const nextSubjects = replaceExisting ? [] : [...prev.subjects];
        const nextSlots = replaceExisting ? [] : [...prev.slots];
        const claimedSlotIds = new Set<string>();

        for (const rec of records) {
          if (rec.dayOfWeek === null || !rec.startTime || !rec.endTime)
            continue;

          const code = (
            rec.subjectCode ??
            rec.subjectName?.slice(0, 6) ??
            "SUB"
          ).toUpperCase();
          const name = rec.subjectName?.trim() || code;

          let subject = nextSubjects.find(
            (s) =>
              s.code.toUpperCase() === code ||
              s.name.toLowerCase() === name.toLowerCase(),
          );

          if (!subject) {
            const existingPrevSub = prev.subjects.find(
              (s) =>
                s.code.toUpperCase() === code ||
                s.name.toLowerCase() === name.toLowerCase(),
            );
            subject = existingPrevSub
              ? { ...existingPrevSub, updatedAt: now }
              : {
                  id: makeId("sub"),
                  semesterId: semester.id,
                  code,
                  name,
                  color:
                    SUBJECT_COLORS[nextSubjects.length % SUBJECT_COLORS.length],
                  targetPercentage:
                    prev.profile?.defaultTargetPercentage ??
                    DEFAULT_ATTENDANCE_TARGET,
                  instructor: rec.faculty?.trim() || undefined,
                  createdAt: now,
                  updatedAt: now,
                };
            nextSubjects.push(subject);
          }

          const slotType: SlotType =
            rec.sessionType === "practical"
              ? "lab"
              : rec.sessionType === "tutorial"
                ? "tutorial"
                : "lecture";

          const division = rec.division ?? prev.profile?.division;
          const batch =
            rec.batch ?? (slotType === "lab" ? prev.profile?.batch : undefined);

          const reusableSlot = replaceExisting
            ? prev.slots.find(
                (s) =>
                  !claimedSlotIds.has(s.id) &&
                  s.subjectId === subject!.id &&
                  s.dayOfWeek === rec.dayOfWeek &&
                  s.startTime === rec.startTime &&
                  (s.slotType ?? "lecture") === slotType &&
                  (s.division ?? "") === (division ?? "") &&
                  (s.batch ?? "") === (batch ?? ""),
              )
            : undefined;

          if (reusableSlot) {
            claimedSlotIds.add(reusableSlot.id);
          }

          nextSlots.push({
            id: reusableSlot?.id ?? makeId("slot"),
            semesterId: semester.id,
            subjectId: subject.id,
            dayOfWeek: rec.dayOfWeek,
            startTime: rec.startTime,
            endTime: rec.endTime,
            room: rec.room ?? undefined,
            faculty: rec.faculty ?? undefined,
            division,
            batch,
            slotType,
            isVerified: true,
            createdAt: reusableSlot?.createdAt ?? now,
            updatedAt: now,
          });
        }

        return {
          ...prev,
          semesters,
          subjects: nextSubjects,
          slots: nextSlots,
        };
      });
    },
    [updateAndPersist],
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
        const semester = ensureSemester(prev, prev.profile);
        const dedupKey = getAttendanceDedupKey(params.dateISO, params.slotId);
        const wm = attWatermarksRef.current[dedupKey];
        const existingIdx = prev.attendanceRecords.findIndex(
          (r) => r.date === params.dateISO && r.slotId === params.slotId,
        );
        const existing =
          existingIdx >= 0 ? prev.attendanceRecords[existingIdx]! : undefined;
        const detId =
          existing?.id ??
          wm?.id ??
          getDeterministicAttendanceId(
            params.dateISO,
            params.slotId,
            params.subjectCode,
          );

        if (params.status === "NOT_MARKED") {
          if (existingIdx < 0) return prev;
          const nextRev =
            Math.max(existing!.revision ?? 1, wm?.revision ?? 0) + 1;
          attWatermarksRef.current[dedupKey] = {
            id: detId,
            revision: nextRev,
            baseRevision: existing!.baseRevision ?? wm?.baseRevision ?? 0,
            lastSyncedRev:
              existing!.lastSyncedRev ??
              existing!.baseRevision ??
              wm?.lastSyncedRev ??
              0,
            editCount: (existing!.editCount ?? wm?.editCount ?? 0) + 1,
            deletedAt: now,
          };
          return {
            ...prev,
            attendanceRecords: prev.attendanceRecords.filter(
              (_, idx) => idx !== existingIdx,
            ),
          };
        }

        const nextRecords = [...prev.attendanceRecords];
        if (existingIdx >= 0) {
          const nextRevision =
            Math.max(
              existing!.revision ?? (existing!.editCount ?? 0) + 1,
              wm?.revision ?? 0,
            ) + 1;
          const nextEditCount = (existing!.editCount ?? 0) + 1;
          const nextSyncedRev =
            existing!.lastSyncedRev ?? existing!.baseRevision ?? 0;
          nextRecords[existingIdx] = {
            ...existing!,
            id: detId,
            status: params.status,
            updatedAt: now,
            editCount: nextEditCount,
            revision: nextRevision,
            lastSyncedRev: nextSyncedRev,
            syncStatus: "pending",
          };
          attWatermarksRef.current[dedupKey] = {
            id: detId,
            revision: nextRevision,
            baseRevision: existing!.baseRevision ?? 0,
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
          attendanceRecords: nextRecords,
        };
      });
    },
    [updateAndPersist],
  );

  const resolveRecordConflict = useCallback(
    async (
      recordKey: string,
      choice: "local" | "remote",
    ): Promise<{ ok: boolean; error?: string }> => {
      const activeUid = ownerUidRef.current;
      const target = conflicts.find((c) => c.recordKey === recordKey);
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
          "You are offline. Reconnect to verify and sync your choice to Cloud Firestore. Both versions remain safely preserved.";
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
            : "Could not verify conflict resolution with Firestore. Both versions have been retained.";
        setLastSyncError(message);
        return { ok: false, error: message };
      } finally {
        if (ownerUidRef.current === activeUid) {
          setIsSyncing(false);
        }
      }
    },
    [conflicts, refreshSyncCounters],
  );

  const previewHoliday = useCallback(
    (dateISO: ISODateString): HolidayImpactPreview =>
      previewHolidayImpact(state, dateISO),
    [state],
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
    },
    [persistHolidaySnapshotsSafely, updateAndPersist],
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
    },
    [persistHolidaySnapshotsSafely, updateAndPersist],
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
      setIsHydrated(false);
      setIsStartupProfileResolved(false);
      skipNextSaveRef.current = true;
      setState(DEFAULT_APP_STATE);
      setAuthUser(user);
      setAuthRequired(false);

      await claimLocalDataForUser(user.uid);
      let current = await loadLocalState(user.uid);
      let syncError: string | null = null;
      let profileResolved = Boolean(current.profile?.onboardingCompleted);

      if (isOnlineRef.current && isFirebaseConfigured()) {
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
          setLastSyncError(null);
        } catch (err) {
          if (err instanceof SyncAuthRequiredError) {
            setAuthRequired(true);
          }
          syncError =
            err instanceof Error
              ? err.message
              : "Cloud sync will retry automatically.";
          setLastSyncError(syncError);
        }
      }

      skipNextSaveRef.current = true;
      prevPersistedStateRef.current = current;
      setState(current);
      setIsStartupProfileResolved(profileResolved || allowProfileSetup);
      setIsHydrated(true);
      await refreshSyncCounters(user.uid);

      return {
        hasCompletedProfile: Boolean(current.profile?.onboardingCompleted),
        syncError,
      };
    },
    [refreshSyncCounters],
  );

  const signInCloud = useCallback(
    async (email: string, password: string) => {
      const user = await signInWithEmail(email, password);
      return completeAuthTransition(user);
    },
    [completeAuthTransition],
  );

  const signUpCloud = useCallback(
    async (email: string, password: string) => {
      const user = await signUpWithEmail(email, password);
      return completeAuthTransition(user, true);
    },
    [completeAuthTransition],
  );

  const sendCloudPasswordReset = useCallback(async (email: string) => {
    await sendPasswordReset(email);
  }, []);

  const retryHydration = useCallback(async () => {
    const activeUid = ownerUidRef.current;
    setStorageError(null);
    setIsHydrated(false);
    try {
      if (activeUid !== LOCAL_OWNER_UID) {
        await claimLocalDataForUser(activeUid);
      }
      const [loaded, lastSync, outbox, unresolved, backups, watermarks, holSnaps, storedTheme] =
        await Promise.all([
          loadLocalState(activeUid),
          getLastSyncTimestamp(activeUid),
          loadOutboxItems(activeUid),
          loadUnresolvedConflicts(activeUid),
          loadConflictBackups(activeUid),
          loadAttendanceWatermarks(activeUid),
          loadHolidaySnapshots(activeUid),
          loadThemePreference(),
        ]);
      attWatermarksRef.current = watermarks;
      holidaySnapshotsRef.current = holSnaps;
      skipNextSaveRef.current = true;
      prevPersistedStateRef.current = loaded;
      setState(loaded);
      setThemePreferenceState(storedTheme ?? loaded.settings.theme ?? "light");
      setLastSyncedAt(lastSync);
      setIsStartupProfileResolved(
        activeUid === LOCAL_OWNER_UID || Boolean(loaded.profile?.onboardingCompleted),
      );
      setPendingCount(
        outbox.filter((i) => i.status !== "failed_permanent").length,
      );
      setFailedPermanentCount(
        outbox.filter((i) => i.status === "failed_permanent").length,
      );
      setConflicts(unresolved.filter(isTrueDivergentConflict));
      setConflictBackups(backups);
      setIsHydrated(true);
      if (activeUid !== LOCAL_OWNER_UID && isOnlineRef.current) {
        void syncForUser(activeUid, { forceFullPull: true });
      }
    } catch (err) {
      setStorageError(
        err instanceof Error
          ? err.message
          : "Local database could not be initialized on this device.",
      );
      setIsHydrated(true);
    }
  }, [syncForUser]);

  const signOutCloud = useCallback(async () => {
    const activeUid = ownerUidRef.current;
    if (
      activeUid !== LOCAL_OWNER_UID &&
      isOnlineRef.current &&
      isFirebaseConfigured()
    ) {
      try {
        await flushOutboxToFirestore(activeUid);
      } catch (err) {
        console.warn('[Auth] Outbox flush deferred across sign-out; pending records preserved locally:', err);
      }
    }
    await signOutCurrentUser();
  }, []);

  const activeSemester = useMemo(
    () => state.semesters.find((s) => s.isActive) ?? state.semesters[0] ?? null,
    [state.semesters],
  );

  const resolvedTheme = themePreference;

  const defaultTarget =
    state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;

  const overallReport = useMemo(() => {
    const sessions = buildEngineSessionsFromSchedule({
      attendanceRecords: state.attendanceRecords,
      slots: state.slots,
      subjects: state.subjects,
      semesters: state.semesters,
      holidays: state.holidays,
      exceptions: state.exceptions,
      anchorDateISO: todayISO,
      lookbackDays: 7,
      semesterStartDate: activeSemester?.startDate,
      filters: {
        division: state.profile?.division,
        batch: state.profile?.batch,
      },
    });

    return calculateOverallAttendanceReport({
      sessions,
      subjects: state.subjects,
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
    activeSemester?.startDate,
    defaultTarget,
  ]);

  const warnings = useMemo(() => {
    if (!state.settings.lowAttendanceAlerts) return [];
    return buildAttendanceWarnings(overallReport, defaultTarget);
  }, [overallReport, defaultTarget, state.settings.lowAttendanceAlerts]);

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

  const value = useMemo<AttendanceContextValue>(
    () => ({
      isHydrated,
      isStartupProfileResolved,
      storageError,
      resolvedTheme,
      setThemePreference,
      state,
      activeSemester,
      overallReport,
      warnings,
      syncStatus,
      conflicts,
      conflictBackups,
      isFirebaseAvailable: isFirebaseConfigured(),
      saveProfile,
      updateSettings,
      addManualSlot,
      deleteSlot,
      updateSubjectTarget,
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
      syncNow,
      retryFailedSync,
      retryHydration,
      resolveRecordConflict,
    }),
    [
      isHydrated,
      isStartupProfileResolved,
      storageError,
      resolvedTheme,
      setThemePreference,
      state,
      activeSemester,
      overallReport,
      warnings,
      syncStatus,
      conflicts,
      conflictBackups,
      saveProfile,
      updateSettings,
      addManualSlot,
      deleteSlot,
      updateSubjectTarget,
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
      syncNow,
      retryFailedSync,
      retryHydration,
      resolveRecordConflict,
    ],
  );

  return (
    <ThemeModeContext.Provider value={resolvedTheme}>
      <AttendanceContext.Provider value={value}>
        {children}
      </AttendanceContext.Provider>
    </ThemeModeContext.Provider>
  );
}

export function useAttendance(): AttendanceContextValue {
  const ctx = useContext(AttendanceContext);
  if (!ctx) {
    throw new Error("useAttendance must be used within AttendanceProvider");
  }
  return ctx;
}
