import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  deduplicateAttendanceRecords,
  getAttendanceDedupKey,
  getDeterministicAttendanceId,
  reconcileStateSnapshots,
  stripKnownDemoArtifacts,
  type AttendanceWatermarkEntry,
} from "@/services/syncEngine";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  MAX_NOTIFICATIONS,
  sortNotificationsNewestFirst,
} from "@/services/notificationEngine";
import type {
  AppNotification,
  AppPersistedState,
  AppSettings,
  AttendanceRecord,
  ConflictResolutionBackup,
  NotificationPreferences,
  RecordConflictItem,
  SyncCollectionName,
  SyncOutboxItem,
} from "@/types/domain";
import {
  normalizeThemePreference,
  type ThemePreference,
} from "@/utils/themePreference";
import {
  deduplicateHolidays,
  type HolidayAttendanceSnapshot,
} from "@/utils/holidayEngine";

export const LEGACY_STORAGE_KEY = "@attendai_state_v1";
export const LOCAL_OWNER_UID = "local";

const STATE_KEY_PREFIX = "@attendai_cache_v2:";
const LEGACY_FALLBACK_STATE_KEY_PREFIX = "@attendai_sqlite_fallback_v2:";
const OUTBOX_KEY_PREFIX = "@attendai_outbox_v2:";
const TOMBSTONE_KEY_PREFIX = "@attendai_tombstones_v2:";
const CONFLICTS_KEY_PREFIX = "@attendai_conflicts_v2:";
const CONFLICT_BACKUPS_KEY_PREFIX = "@attendai_conflict_backups_v2:";
const ATT_WATERMARKS_KEY_PREFIX = "@attendai_att_watermarks_v2:";
const HOLIDAY_SNAPSHOTS_KEY_PREFIX = "@attendai_holiday_snapshots_v1:";
const NOTIFICATIONS_KEY_PREFIX = "@attendai_notifications_v1:";
const NOTIFICATION_PREFS_KEY_PREFIX = "@attendai_notification_prefs_v1:";
const META_KEY_PREFIX = "@attendai_meta_v2:";
const DEVICE_ID_KEY = "@attendai_device_id_v1";
const MIGRATED_LEGACY_KEY = "@attendai_migrated_legacy_v1";
const THEME_PREFERENCE_KEY = "@attendanceos_theme_preference_v1";

export async function loadThemePreference(): Promise<ThemePreference | null> {
  const stored = await AsyncStorage.getItem(THEME_PREFERENCE_KEY);
  return stored === null ? null : normalizeThemePreference(stored);
}

export async function saveThemePreference(
  preference: ThemePreference,
): Promise<void> {
  await AsyncStorage.setItem(THEME_PREFERENCE_KEY, preference);
}

export const EMPTY_APP_STATE: AppPersistedState = {
  version: 1,
  profile: null,
  semesters: [],
  subjects: [],
  slots: [],
  attendanceRecords: [],
  holidays: [],
  exceptions: [],
  settings: {
    theme: "light",
    splitTheoryPractical: true,
    lowAttendanceAlerts: true,
  },
};

type TombstoneCollection = Exclude<SyncCollectionName, "profile" | "settings">;
type TombstoneMap = Partial<
  Record<TombstoneCollection, Record<string, string>>
>;

export interface OutboxMutation {
  collection: SyncCollectionName;
  docId: string;
  operation: "upsert" | "delete";
  payloadJson: string | null;
  clientUpdatedAt: string;
  revision: number;
}

export interface OutboxCommitRef {
  opId: string;
  clientUpdatedAt: string;
  revision: number;
  collection: SyncCollectionName;
  docId: string;
}

let writeChain: Promise<void> = Promise.resolve();
const slotWriteQueues = new Map<string, Promise<void>>();
const stateCacheByOwner = new Map<string, AppPersistedState>();
const outboxCacheByOwner = new Map<string, SyncOutboxItem[]>();
const tombstonesCacheByOwner = new Map<string, TombstoneMap>();
const watermarksCacheByOwner = new Map<
  string,
  Record<string, AttendanceWatermarkEntry>
>();
const holidaySnapshotsCacheByOwner = new Map<
  string,
  Record<string, HolidayAttendanceSnapshot>
>();
const conflictsCacheByOwner = new Map<string, RecordConflictItem[]>();
const conflictBackupsCacheByOwner = new Map<
  string,
  ConflictResolutionBackup[]
>();
const lastSyncAtCacheByOwner = new Map<string, string | null>();
const notificationsCacheByOwner = new Map<string, AppNotification[]>();
const notificationPrefsCacheByOwner = new Map<string, NotificationPreferences>();
let cachedDeviceId: string | null = null;
const recoveredInFlightOwners = new Set<string>();

function enqueueSerializedWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeChain.then(task, task);
  writeChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function enqueueSlotWrite<T>(
  slotKey: string,
  task: () => Promise<T>,
): Promise<T> {
  const prev = slotWriteQueues.get(slotKey) ?? Promise.resolve();
  const next = prev.then(task, task);
  const cleanup = next.then(
    () => undefined,
    () => undefined,
  );
  slotWriteQueues.set(slotKey, cleanup);
  void cleanup.finally(() => {
    if (slotWriteQueues.get(slotKey) === cleanup) {
      slotWriteQueues.delete(slotKey);
    }
  });
  return next;
}

function generateDeviceId(): string {
  const randA = Math.random().toString(36).slice(2, 8);
  const randB = Math.random().toString(36).slice(2, 8);
  return `dev-${Date.now().toString(36)}-${randA}${randB}`;
}

export async function getInstallDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (existing) {
    cachedDeviceId = existing;
    return existing;
  }
  const created = generateDeviceId();
  await AsyncStorage.setItem(DEVICE_ID_KEY, created);
  cachedDeviceId = created;
  return created;
}

function parseJsonSafe<T>(raw: string, label: string = "storage"): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn(`[LocalDb] Failed to parse JSON for ${label}:`, err);
    return null;
  }
}

function normalizeStateShape(
  parsed: Partial<AppPersistedState> | null | undefined,
): AppPersistedState {
  if (!parsed) return { ...EMPTY_APP_STATE };
  return stripKnownDemoArtifacts({
    version: 1,
    profile: parsed.profile ?? null,
    semesters: Array.isArray(parsed.semesters) ? parsed.semesters : [],
    subjects: Array.isArray(parsed.subjects) ? parsed.subjects : [],
    slots: Array.isArray(parsed.slots) ? parsed.slots : [],
    attendanceRecords: deduplicateAttendanceRecords(
      Array.isArray(parsed.attendanceRecords) ? parsed.attendanceRecords : [],
    ),
    holidays: deduplicateHolidays(
      Array.isArray(parsed.holidays) ? parsed.holidays : [],
    ),
    exceptions: Array.isArray(parsed.exceptions) ? parsed.exceptions : [],
    settings: {
      theme: normalizeThemePreference(parsed.settings?.theme),
      splitTheoryPractical: parsed.settings?.splitTheoryPractical ?? true,
      lowAttendanceAlerts: parsed.settings?.lowAttendanceAlerts ?? true,
      updatedAt: parsed.settings?.updatedAt,
    },
  });
}

function hasMeaningfulState(state: AppPersistedState): boolean {
  return Boolean(
    state.profile ||
    state.semesters.length > 0 ||
    state.subjects.length > 0 ||
    state.slots.length > 0 ||
    state.attendanceRecords.length > 0 ||
    state.holidays.length > 0 ||
    state.exceptions.length > 0,
  );
}

interface EntityDiffResult<T> {
  upserts: T[];
  deletes: { key: string; deletedAt: string; payload: T }[];
}

function computeListDiff<T extends { updatedAt?: string }>(
  prevItems: readonly T[],
  nextItems: readonly T[],
  getKey: (item: T) => string,
  now: string,
): EntityDiffResult<T> {
  const prevMap = new Map<string, T>();
  for (const item of prevItems) prevMap.set(getKey(item), item);

  const nextMap = new Map<string, T>();
  for (const item of nextItems) nextMap.set(getKey(item), item);

  const upserts: T[] = [];
  const deletes: { key: string; deletedAt: string; payload: T }[] = [];

  for (const [key, item] of nextMap.entries()) {
    const prev = prevMap.get(key);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(item)) {
      upserts.push(item);
    }
  }

  for (const [key, prevItem] of prevMap.entries()) {
    if (!nextMap.has(key)) {
      deletes.push({
        key,
        deletedAt: now,
        payload: {
          ...prevItem,
          updatedAt: now,
          deletedAt: now,
        },
      });
    }
  }

  return { upserts, deletes };
}

function enrichAttendanceRecords(
  records: readonly AttendanceRecord[],
  deviceId: string,
  watermarks: Readonly<Record<string, AttendanceWatermarkEntry>>,
  forcePendingKeys?: ReadonlySet<string>,
): AttendanceRecord[] {
  return deduplicateAttendanceRecords(records).map((rec) => {
    const key = getAttendanceDedupKey(rec.date, rec.slotId);
    const wm = watermarks[key];
    const minNextRev = wm && wm.deletedAt ? wm.revision + 1 : (wm?.revision ?? 1);
    const rev = Math.max(rec.revision ?? (rec.editCount ?? 0) + 1, minNextRev);
    const fallbackSynced =
      wm?.lastSyncedRev ?? rec.baseRevision ?? (rec.syncStatus === "synced" ? rev : 0);
    const isTouched = forcePendingKeys?.has(key) ?? false;
    return {
      ...rec,
      id:
        wm?.id ??
        (rec.id && !rec.id.startsWith("att-")
          ? rec.id
          : getDeterministicAttendanceId(rec.date, rec.slotId, rec.subjectCode)),
      createdAt: rec.createdAt ?? rec.markedAt ?? rec.updatedAt,
      editCount: Math.max(
        rec.editCount ?? 0,
        wm ? wm.editCount + (wm.deletedAt ? 1 : 0) : 0,
      ),
      revision: rev,
      baseRevision: Math.max(rec.baseRevision ?? 0, wm?.baseRevision ?? 0),
      lastSyncedRev: rec.lastSyncedRev ?? fallbackSynced,
      deviceId: rec.deviceId || deviceId,
      syncStatus: isTouched ? "pending" : (rec.syncStatus ?? "pending"),
    };
  });
}

function enrichEntityRevisionAndCreatedAt<
  T extends { id: string; createdAt?: string; updatedAt?: string; revision?: number },
>(
  prevItems: readonly T[],
  nextItems: readonly T[],
  getKey: (item: T) => string,
): T[] {
  const prevMap = new Map<string, T>();
  for (const item of prevItems) {
    prevMap.set(getKey(item), item);
  }
  return nextItems.map((item) => {
    const prev = prevMap.get(getKey(item));
    if (!prev) {
      return {
        ...item,
        revision: typeof item.revision === "number" && item.revision >= 1 ? Math.trunc(item.revision) : 1,
      };
    }
    const prevRev = typeof prev.revision === "number" && prev.revision >= 1 ? Math.trunc(prev.revision) : 1;
    const nextRev = typeof item.revision === "number" && item.revision >= 1 ? Math.trunc(item.revision) : 1;
    const changed = JSON.stringify(prev) !== JSON.stringify(item);
    return {
      ...item,
      ...(prev.createdAt ? { createdAt: prev.createdAt } : {}),
      revision: changed ? Math.max(prevRev, nextRev) + 1 : Math.max(prevRev, nextRev),
    };
  });
}

function buildDiffMutations(
  prevState: AppPersistedState,
  nextState: AppPersistedState,
  now: string,
  watermarks: Readonly<Record<string, AttendanceWatermarkEntry>>,
): {
  mutations: OutboxMutation[];
  tombstonesToAdd: TombstoneMap;
} {
  const mutations: OutboxMutation[] = [];
  const tombstonesToAdd: TombstoneMap = {};

  if (
    nextState.profile &&
    JSON.stringify(prevState.profile) !== JSON.stringify(nextState.profile)
  ) {
    mutations.push({
      collection: "profile",
      docId: "profile",
      operation: "upsert",
      payloadJson: JSON.stringify(nextState.profile),
      clientUpdatedAt: nextState.profile.updatedAt || now,
      revision: nextState.profile.revision ?? 1,
    });
  }

  if (
    JSON.stringify(prevState.settings) !== JSON.stringify(nextState.settings)
  ) {
    const stampedSettings: AppSettings = {
      ...nextState.settings,
      updatedAt: nextState.settings.updatedAt ?? now,
    };
    mutations.push({
      collection: "settings",
      docId: "settings",
      operation: "upsert",
      payloadJson: JSON.stringify(stampedSettings),
      clientUpdatedAt: stampedSettings.updatedAt ?? now,
      revision: stampedSettings.revision ?? 1,
    });
  }

  function addListMutations<
    T extends { id: string; updatedAt?: string; revision?: number },
  >(
    collection: TombstoneCollection,
    diff: EntityDiffResult<T>,
    getKey: (item: T) => string,
  ): void {
    for (const item of diff.upserts) {
      const key = getKey(item);
      mutations.push({
        collection,
        docId: key,
        operation: "upsert",
        payloadJson: JSON.stringify(item),
        clientUpdatedAt: item.updatedAt ?? now,
        revision: item.revision ?? 1,
      });
    }
    for (const del of diff.deletes) {
      const wmRev = collection === "attendanceRecords" ? (watermarks[del.key]?.revision ?? 0) : 0;
      const prevRev = del.payload.revision ?? 1;
      const nextRev = Math.max(prevRev, wmRev, 1) + 1;
      const deletePayload = {
        ...del.payload,
        revision: nextRev,
        updatedAt: del.deletedAt,
        deletedAt: del.deletedAt,
      };
      mutations.push({
        collection,
        docId: del.key,
        operation: "delete",
        payloadJson: JSON.stringify(deletePayload),
        clientUpdatedAt: del.deletedAt,
        revision: nextRev,
      });
      const bucket = (tombstonesToAdd[collection] ??= {});
      bucket[del.key] = del.deletedAt;
    }
  }

  addListMutations(
    "semesters",
    computeListDiff(prevState.semesters, nextState.semesters, (s) => s.id, now),
    (s) => s.id,
  );
  addListMutations(
    "subjects",
    computeListDiff(prevState.subjects, nextState.subjects, (s) => s.id, now),
    (s) => s.id,
  );
  addListMutations(
    "timetableSlots",
    computeListDiff(prevState.slots, nextState.slots, (s) => s.id, now),
    (s) => s.id,
  );
  addListMutations(
    "attendanceRecords",
    computeListDiff(
      prevState.attendanceRecords,
      nextState.attendanceRecords,
      (r) => getAttendanceDedupKey(r.date, r.slotId),
      now,
    ),
    (r) => getAttendanceDedupKey(r.date, r.slotId),
  );
  addListMutations(
    "holidays",
    computeListDiff(prevState.holidays, nextState.holidays, (h) => h.id, now),
    (h) => h.id,
  );
  addListMutations(
    "exceptions",
    computeListDiff(
      prevState.exceptions,
      nextState.exceptions,
      (e) => e.id,
      now,
    ),
    (e) => e.id,
  );

  return { mutations, tombstonesToAdd };
}

/**
 * Non-destructively migrates any legacy AsyncStorage snapshot (@attendai_state_v1) or
 * previous fallback bucket into the unified Firestore offline cache key.
 */
async function migrateLegacyCacheIfNeeded(ownerUid: string): Promise<void> {
  const targetKey = `${STATE_KEY_PREFIX}${ownerUid}`;
  const existingTarget = await AsyncStorage.getItem(targetKey);
  if (!existingTarget) {
    const legacyFallbackRaw = await AsyncStorage.getItem(
      `${LEGACY_FALLBACK_STATE_KEY_PREFIX}${ownerUid}`,
    );
    if (legacyFallbackRaw) {
      const normalized = normalizeStateShape(
        parseJsonSafe<Partial<AppPersistedState>>(legacyFallbackRaw),
      );
      if (hasMeaningfulState(normalized)) {
        await AsyncStorage.setItem(targetKey, JSON.stringify(normalized));
      }
    }
  }

  const migratedFlag = await AsyncStorage.getItem(MIGRATED_LEGACY_KEY);
  if (migratedFlag === "1") return;

  if (ownerUid === LOCAL_OWNER_UID) {
    const currentLocal = await AsyncStorage.getItem(
      `${STATE_KEY_PREFIX}${LOCAL_OWNER_UID}`,
    );
    if (!currentLocal) {
      const legacyRaw = await AsyncStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = normalizeStateShape(
          parseJsonSafe<Partial<AppPersistedState>>(legacyRaw, "legacyState"),
        );
        if (hasMeaningfulState(parsed)) {
          await AsyncStorage.setItem(
            `${STATE_KEY_PREFIX}${LOCAL_OWNER_UID}`,
            JSON.stringify(parsed),
          );
        }
      }
    }
    await AsyncStorage.setItem(MIGRATED_LEGACY_KEY, "1");
  }
}

async function readStateRaw(ownerUid: string): Promise<AppPersistedState> {
  const cached = stateCacheByOwner.get(ownerUid);
  if (cached) return cached;
  await migrateLegacyCacheIfNeeded(ownerUid);
  const raw = await AsyncStorage.getItem(`${STATE_KEY_PREFIX}${ownerUid}`);
  if (!raw) {
    const empty = { ...EMPTY_APP_STATE };
    stateCacheByOwner.set(ownerUid, empty);
    return empty;
  }
  const parsed = parseJsonSafe<Partial<AppPersistedState>>(
    raw,
    `state:${ownerUid}`,
  );
  if (!parsed || typeof parsed !== "object") {
    throw new Error(
      "Saved local attendance storage appears corrupted and could not be read safely.",
    );
  }
  const normalized = normalizeStateShape(parsed);
  stateCacheByOwner.set(ownerUid, normalized);
  return normalized;
}

async function loadOutboxStore(ownerUid: string): Promise<SyncOutboxItem[]> {
  const cached = outboxCacheByOwner.get(ownerUid);
  if (cached) return [...cached];
  const raw = await AsyncStorage.getItem(`${OUTBOX_KEY_PREFIX}${ownerUid}`);
  if (!raw) {
    outboxCacheByOwner.set(ownerUid, []);
    return [];
  }
  const items = parseJsonSafe<SyncOutboxItem[]>(raw, `outbox:${ownerUid}`) ?? [];
  const shouldRecoverInFlight = !recoveredInFlightOwners.has(ownerUid);
  recoveredInFlightOwners.add(ownerUid);

  const normalized = items.map((item) => ({
    ...item,
    revision: item.revision ?? 1,
    status:
      shouldRecoverInFlight && item.status === "in_flight"
        ? "pending"
        : (item.status ?? "pending"),
    nextRetryAt: item.nextRetryAt ?? null,
  }));
  outboxCacheByOwner.set(ownerUid, normalized);
  return [...normalized];
}

async function saveOutboxStore(
  ownerUid: string,
  items: readonly SyncOutboxItem[],
): Promise<void> {
  const copy = [...items];
  await AsyncStorage.setItem(
    `${OUTBOX_KEY_PREFIX}${ownerUid}`,
    JSON.stringify(copy),
  );
  outboxCacheByOwner.set(ownerUid, copy);
}

async function loadTombstoneStore(ownerUid: string): Promise<TombstoneMap> {
  const cached = tombstonesCacheByOwner.get(ownerUid);
  if (cached) {
    const cloned: TombstoneMap = {};
    for (const [k, v] of Object.entries(cached)) {
      if (v) cloned[k as TombstoneCollection] = { ...v };
    }
    return cloned;
  }
  const raw = await AsyncStorage.getItem(`${TOMBSTONE_KEY_PREFIX}${ownerUid}`);
  if (!raw) {
    tombstonesCacheByOwner.set(ownerUid, {});
    return {};
  }
  const parsed = parseJsonSafe<TombstoneMap>(raw, `tombstones:${ownerUid}`) ?? {};
  tombstonesCacheByOwner.set(ownerUid, parsed);
  const cloned: TombstoneMap = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (v) cloned[k as TombstoneCollection] = { ...v };
  }
  return cloned;
}

export async function loadAttendanceWatermarks(
  ownerUid: string,
): Promise<Record<string, AttendanceWatermarkEntry>> {
  const cached = watermarksCacheByOwner.get(ownerUid);
  if (cached) return { ...cached };
  const raw = await AsyncStorage.getItem(
    `${ATT_WATERMARKS_KEY_PREFIX}${ownerUid}`,
  );
  if (!raw) {
    watermarksCacheByOwner.set(ownerUid, {});
    return {};
  }
  const parsed =
    parseJsonSafe<Record<string, AttendanceWatermarkEntry>>(
      raw,
      `watermarks:${ownerUid}`,
    ) ?? {};
  watermarksCacheByOwner.set(ownerUid, parsed);
  return { ...parsed };
}

function mergeWatermarksFromState(
  existing: Readonly<Record<string, AttendanceWatermarkEntry>>,
  records: readonly AttendanceRecord[],
  deletedKeysWithAt?: Readonly<Record<string, string>>,
): Record<string, AttendanceWatermarkEntry> {
  const next: Record<string, AttendanceWatermarkEntry> = { ...existing };
  for (const rec of records) {
    const key = getAttendanceDedupKey(rec.date, rec.slotId);
    const prev = next[key];
    const rev = Math.max(rec.revision ?? 1, prev?.revision ?? 0);
    const baseRev = Math.max(rec.baseRevision ?? 0, prev?.baseRevision ?? 0);
    const syncedRev = Math.max(
      rec.lastSyncedRev ?? rec.baseRevision ?? 0,
      prev?.lastSyncedRev ?? 0,
    );
    next[key] = {
      id: rec.id || prev?.id || getDeterministicAttendanceId(rec.date, rec.slotId, rec.subjectCode),
      semesterId: rec.semesterId || prev?.semesterId,
      subjectId: rec.subjectId || prev?.subjectId,
      createdAt: rec.createdAt || prev?.createdAt || rec.markedAt || rec.updatedAt,
      revision: rev,
      baseRevision: baseRev,
      lastSyncedRev: syncedRev,
      editCount: Math.max(rec.editCount ?? 0, prev?.editCount ?? 0),
    };
  }
  if (deletedKeysWithAt) {
    const activeKeys = new Set(
      records.map((r) => getAttendanceDedupKey(r.date, r.slotId)),
    );
    for (const [key, deletedAt] of Object.entries(deletedKeysWithAt)) {
      if (activeKeys.has(key)) continue;
      const prev = next[key];
      const [date = "", slotId = ""] = key.split("__");
      const nextRev = Math.max((prev?.revision ?? 1) + (prev?.deletedAt ? 0 : 1), 2);
      next[key] = {
        id: prev?.id ?? getDeterministicAttendanceId(date, slotId),
        semesterId: prev?.semesterId,
        subjectId: prev?.subjectId,
        createdAt: prev?.createdAt ?? deletedAt,
        revision: nextRev,
        baseRevision: prev?.baseRevision ?? 0,
        lastSyncedRev: prev?.lastSyncedRev ?? 0,
        editCount: prev ? prev.editCount + (prev.deletedAt ? 0 : 1) : 1,
        deletedAt,
      };
    }
  }
  return next;
}

export async function loadLocalState(
  ownerUid: string = LOCAL_OWNER_UID,
): Promise<AppPersistedState> {
  return readStateRaw(ownerUid);
}

export async function saveLocalState(
  ownerUid: string,
  prevState: AppPersistedState,
  nextState: AppPersistedState,
  options: { queueOutbox?: boolean } = {},
): Promise<AppPersistedState> {
  const deviceId = await getInstallDeviceId();
  const now = new Date().toISOString();
  const prelimNext = normalizeStateShape(nextState);
  const shouldQueue = options.queueOutbox ?? ownerUid !== LOCAL_OWNER_UID;

  const attDiffPreview = computeListDiff(
    prevState.attendanceRecords,
    prelimNext.attendanceRecords,
    (r) => getAttendanceDedupKey(r.date, r.slotId),
    now,
  );
  const touchedKeys = new Set(
    attDiffPreview.upserts.map((r) => getAttendanceDedupKey(r.date, r.slotId)),
  );
  const watermarks = await loadAttendanceWatermarks(ownerUid);
  const profileChanged =
    Boolean(prelimNext.profile) &&
    JSON.stringify(prevState.profile) !== JSON.stringify(prelimNext.profile);
  const enrichedProfile = prelimNext.profile
    ? {
        ...prelimNext.profile,
        createdAt: prevState.profile?.createdAt ?? prelimNext.profile.createdAt,
        revision: profileChanged
          ? Math.max(
              prevState.profile?.revision ?? 0,
              prelimNext.profile.revision ?? 0,
            ) + (prevState.profile ? 1 : 0) || 1
          : Math.max(prevState.profile?.revision ?? 1, prelimNext.profile.revision ?? 1),
      }
    : null;

  const settingsChanged =
    JSON.stringify(prevState.settings) !== JSON.stringify(prelimNext.settings);
  const enrichedSettings: AppSettings = {
    ...prelimNext.settings,
    updatedAt: settingsChanged
      ? prelimNext.settings.updatedAt &&
        prelimNext.settings.updatedAt !== prevState.settings.updatedAt
        ? prelimNext.settings.updatedAt
        : now
      : (prelimNext.settings.updatedAt ?? prevState.settings.updatedAt),
    revision: settingsChanged
      ? Math.max(prevState.settings.revision ?? 0, prelimNext.settings.revision ?? 0) + 1
      : Math.max(prevState.settings.revision ?? 1, prelimNext.settings.revision ?? 1),
  };

  const enrichedNext: AppPersistedState = {
    ...prelimNext,
    profile: enrichedProfile,
    settings: enrichedSettings,
    semesters: enrichEntityRevisionAndCreatedAt(
      prevState.semesters,
      prelimNext.semesters,
      (s) => s.id,
    ),
    subjects: enrichEntityRevisionAndCreatedAt(
      prevState.subjects,
      prelimNext.subjects,
      (s) => s.id,
    ),
    slots: enrichEntityRevisionAndCreatedAt(
      prevState.slots,
      prelimNext.slots,
      (s) => s.id,
    ),
    holidays: enrichEntityRevisionAndCreatedAt(
      prevState.holidays,
      prelimNext.holidays,
      (h) => h.id,
    ),
    exceptions: enrichEntityRevisionAndCreatedAt(
      prevState.exceptions,
      prelimNext.exceptions,
      (e) => e.id,
    ),
    attendanceRecords: enrichAttendanceRecords(
      prelimNext.attendanceRecords,
      deviceId,
      watermarks,
      touchedKeys,
    ),
  };

  const { mutations, tombstonesToAdd } = buildDiffMutations(
    prevState,
    enrichedNext,
    now,
    watermarks,
  );

  await enqueueSerializedWrite(async () => {
    await AsyncStorage.setItem(
      `${STATE_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(enrichedNext),
    );
    stateCacheByOwner.set(ownerUid, enrichedNext);
    const nextWatermarks = mergeWatermarksFromState(
      watermarks,
      enrichedNext.attendanceRecords,
      tombstonesToAdd.attendanceRecords,
    );
    await AsyncStorage.setItem(
      `${ATT_WATERMARKS_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(nextWatermarks),
    );
    watermarksCacheByOwner.set(ownerUid, nextWatermarks);

    const activeAttKeys = new Set(
      enrichedNext.attendanceRecords.map((r) =>
        getAttendanceDedupKey(r.date, r.slotId),
      ),
    );
    const activeHolidayIds = new Set(
      enrichedNext.holidays.map((h) => h.id),
    );
    const currentTombstones = await loadTombstoneStore(ownerUid);
    let tombstonesChanged = false;
    if (currentTombstones.attendanceRecords) {
      for (const activeKey of activeAttKeys) {
        if (activeKey in currentTombstones.attendanceRecords) {
          delete currentTombstones.attendanceRecords[activeKey];
          tombstonesChanged = true;
        }
      }
    }
    if (currentTombstones.holidays) {
      for (const activeHolidayId of activeHolidayIds) {
        if (activeHolidayId in currentTombstones.holidays) {
          delete currentTombstones.holidays[activeHolidayId];
          tombstonesChanged = true;
        }
      }
    }
    if (Object.keys(tombstonesToAdd).length > 0) {
      tombstonesChanged = true;
      for (const [col, entries] of Object.entries(tombstonesToAdd)) {
        const typedCol = col as TombstoneCollection;
        currentTombstones[typedCol] = {
          ...(currentTombstones[typedCol] ?? {}),
          ...(entries ?? {}),
        };
      }
    }
    if (tombstonesChanged) {
      await AsyncStorage.setItem(
        `${TOMBSTONE_KEY_PREFIX}${ownerUid}`,
        JSON.stringify(currentTombstones),
      );
      tombstonesCacheByOwner.set(ownerUid, currentTombstones);
    }

    if (shouldQueue && mutations.length > 0) {
      const existing = await loadOutboxStore(ownerUid);
      const byKey = new Map(
        existing.map((i) => [`${i.collection}:${i.docId}`, i]),
      );
      for (const m of mutations) {
        byKey.set(`${m.collection}:${m.docId}`, {
          opId: `${ownerUid}:${m.collection}:${m.docId}`,
          ownerUid,
          collection: m.collection,
          docId: m.docId,
          operation: m.operation,
          payloadJson: m.payloadJson,
          clientUpdatedAt: m.clientUpdatedAt,
          revision: m.revision,
          status: "pending",
          attempts: 0,
          nextRetryAt: null,
          lastError: null,
          createdAt: now,
        });
      }
      await saveOutboxStore(ownerUid, Array.from(byKey.values()));
    }
  });

  return enrichedNext;
}

export async function replaceMergedLocalState(
  ownerUid: string,
  mergedState: AppPersistedState,
  tombstones?: TombstoneMap,
): Promise<void> {
  const deviceId = await getInstallDeviceId();
  const watermarks = await loadAttendanceWatermarks(ownerUid);
  const normalized = normalizeStateShape(mergedState);
  const enriched: AppPersistedState = {
    ...normalized,
    attendanceRecords: enrichAttendanceRecords(
      normalized.attendanceRecords,
      deviceId,
      watermarks,
    ),
  };

  return enqueueSerializedWrite(async () => {
    await AsyncStorage.setItem(
      `${STATE_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(enriched),
    );
    stateCacheByOwner.set(ownerUid, enriched);
    const nextWatermarks = mergeWatermarksFromState(
      watermarks,
      enriched.attendanceRecords,
      tombstones?.attendanceRecords,
    );
    await AsyncStorage.setItem(
      `${ATT_WATERMARKS_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(nextWatermarks),
    );
    watermarksCacheByOwner.set(ownerUid, nextWatermarks);
    if (tombstones) {
      await AsyncStorage.setItem(
        `${TOMBSTONE_KEY_PREFIX}${ownerUid}`,
        JSON.stringify(tombstones),
      );
      tombstonesCacheByOwner.set(ownerUid, tombstones);
    }
  });
}

export async function loadLocalTombstones(
  ownerUid: string,
): Promise<TombstoneMap> {
  return loadTombstoneStore(ownerUid);
}

export async function loadOutboxItems(
  ownerUid: string,
): Promise<SyncOutboxItem[]> {
  if (ownerUid === LOCAL_OWNER_UID) return [];
  const items = await loadOutboxStore(ownerUid);
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function loadReadyOutboxItems(
  ownerUid: string,
  nowISO: string = new Date().toISOString(),
): Promise<SyncOutboxItem[]> {
  const all = await loadOutboxItems(ownerUid);
  return all.filter(
    (item) =>
      item.status === "pending" &&
      (!item.nextRetryAt || item.nextRetryAt <= nowISO),
  );
}

export async function markOutboxItemsInFlight(
  ownerUid: string,
  opIds: readonly string[],
): Promise<void> {
  if (opIds.length === 0) return;
  return enqueueSerializedWrite(async () => {
    const set = new Set(opIds);
    const existing = await loadOutboxStore(ownerUid);
    await saveOutboxStore(
      ownerUid,
      existing.map((i) =>
        set.has(i.opId) && i.status === "pending"
          ? { ...i, status: "in_flight" }
          : i,
      ),
    );
  });
}

export async function markOutboxItemsCompleted(
  ownerUid: string,
  refs: readonly OutboxCommitRef[],
): Promise<void> {
  if (refs.length === 0) return;
  return enqueueSerializedWrite(async () => {
    const refMap = new Map(refs.map((r) => [r.opId, r]));
    const existingOutbox = await loadOutboxStore(ownerUid);
    await saveOutboxStore(
      ownerUid,
      existingOutbox.filter((item) => {
        const committed = refMap.get(item.opId);
        if (!committed) return true;
        // Preserve item if edited again while this upload was in flight.
        return (
          item.clientUpdatedAt !== committed.clientUpdatedAt ||
          item.revision !== committed.revision
        );
      }),
    );

    const syncedAttRefs = new Map(
      refs
        .filter((r) => r.collection === "attendanceRecords")
        .map((r) => [r.docId, r]),
    );
    if (syncedAttRefs.size > 0) {
      const state = await readStateRaw(ownerUid);
      let changed = false;
      const nextRecords = state.attendanceRecords.map((rec) => {
        const key = getAttendanceDedupKey(rec.date, rec.slotId);
        const committed = syncedAttRefs.get(key);
        if (!committed) return rec;
        if (
          rec.updatedAt === committed.clientUpdatedAt &&
          (rec.revision ?? 1) === committed.revision
        ) {
          changed = true;
          return {
            ...rec,
            syncStatus: "synced" as const,
            baseRevision: rec.revision ?? 1,
            lastSyncedRev: rec.revision ?? 1,
          };
        }
        // Advance baseRevision/lastSyncedRev even when a newer local edit superseded this in-flight commit,
        // so the next sync knows Firestore already holds at least committed.revision.
        const currentRev = rec.revision ?? 1;
        const currentBase = rec.baseRevision ?? 0;
        const currentSynced = rec.lastSyncedRev ?? currentBase;
        if (
          currentRev >= committed.revision &&
          committed.revision > Math.min(currentBase, currentSynced)
        ) {
          changed = true;
          return {
            ...rec,
            baseRevision: Math.max(currentBase, committed.revision),
            lastSyncedRev: Math.max(currentSynced, committed.revision),
          };
        }
        return rec;
      });
      if (changed) {
        const updatedState: AppPersistedState = {
          ...state,
          attendanceRecords: nextRecords,
        };
        await AsyncStorage.setItem(
          `${STATE_KEY_PREFIX}${ownerUid}`,
          JSON.stringify(updatedState),
        );
        stateCacheByOwner.set(ownerUid, updatedState);
      }
      const existingWm = await loadAttendanceWatermarks(ownerUid);
      const updatedWm = { ...existingWm };
      for (const [docId, ref] of syncedAttRefs.entries()) {
        const prev = updatedWm[docId];
        if (prev) {
          updatedWm[docId] = {
            ...prev,
            revision: Math.max(prev.revision, ref.revision),
            baseRevision: Math.max(prev.baseRevision, ref.revision),
            lastSyncedRev: Math.max(prev.lastSyncedRev, ref.revision),
          };
        }
      }
      await AsyncStorage.setItem(
        `${ATT_WATERMARKS_KEY_PREFIX}${ownerUid}`,
        JSON.stringify(updatedWm),
      );
      watermarksCacheByOwner.set(ownerUid, updatedWm);
    }
  });
}

export async function recordOutboxRetryFailure(
  ownerUid: string,
  refs: readonly OutboxCommitRef[],
  details: {
    errorMessage: string;
    permanent: boolean;
    nextRetryAt: string | null;
  },
): Promise<void> {
  if (refs.length === 0) return;
  return enqueueSerializedWrite(async () => {
    const nextStatus = details.permanent ? "failed_permanent" : "pending";
    const refMap = new Map(refs.map((r) => [r.opId, r]));
    const existing = await loadOutboxStore(ownerUid);
    await saveOutboxStore(
      ownerUid,
      existing.map((item) => {
        const failed = refMap.get(item.opId);
        if (!failed || item.clientUpdatedAt !== failed.clientUpdatedAt)
          return item;
        return {
          ...item,
          status: nextStatus,
          attempts: item.attempts + 1,
          nextRetryAt: details.permanent ? null : details.nextRetryAt,
          lastError: details.errorMessage,
        };
      }),
    );
  });
}

export async function requeueFailedOutboxItems(
  ownerUid: string,
): Promise<void> {
  if (ownerUid === LOCAL_OWNER_UID) return;
  return enqueueSerializedWrite(async () => {
    const [existing, localState] = await Promise.all([
      loadOutboxStore(ownerUid),
      readStateRaw(ownerUid).catch(() => null),
    ]);
    const localAttByKey = new Map(
      (localState?.attendanceRecords ?? []).map((r) => [
        getAttendanceDedupKey(r.date, r.slotId),
        r,
      ]),
    );

    await saveOutboxStore(
      ownerUid,
      existing.map((item) => {
        if (item.status !== "failed_permanent" && item.status !== "in_flight") {
          return item;
        }
        let nextPayloadJson = item.payloadJson;
        try {
          const parsed = item.payloadJson
            ? (JSON.parse(item.payloadJson) as Record<string, unknown>)
            : {};
          if (parsed && typeof parsed === "object") {
            if (typeof parsed.deletedAt !== "string") {
              delete parsed.deletedAt;
            }
            if (item.collection === "attendanceRecords") {
              const localRec = localAttByKey.get(item.docId);
              if (localRec) {
                const merged: Record<string, unknown> = {
                  ...parsed,
                  ...localRec,
                  revision: Math.max(
                    typeof parsed.revision === "number" ? parsed.revision : 1,
                    localRec.revision ?? 1,
                    item.revision ?? 1,
                  ),
                };
                if (typeof merged.deletedAt !== "string") {
                  delete merged.deletedAt;
                }
                nextPayloadJson = JSON.stringify(merged);
              } else {
                nextPayloadJson = JSON.stringify(parsed);
              }
            } else {
              nextPayloadJson = JSON.stringify(parsed);
            }
          }
        } catch {
          // Preserve existing payloadJson if unparseable; parseOutboxPayload will normalize it safely.
        }
        return {
          ...item,
          payloadJson: nextPayloadJson,
          status: "pending",
          attempts: 0,
          nextRetryAt: null,
          lastError: null,
        };
      }),
    );
  });
}

export async function upsertOutboxFailures(
  ownerUid: string,
  items: readonly {
    collection: SyncCollectionName;
    docId: string;
    operation: "upsert" | "delete";
    payload: Record<string, unknown>;
    clientUpdatedAt: string;
    revision: number;
  }[],
  details: {
    errorMessage: string;
    permanent: boolean;
    nextRetryAt: string | null;
  },
): Promise<void> {
  if (ownerUid === LOCAL_OWNER_UID || items.length === 0) return;
  const now = new Date().toISOString();
  return enqueueSerializedWrite(async () => {
    const existing = await loadOutboxStore(ownerUid);
    const byKey = new Map(existing.map((i) => [`${i.collection}:${i.docId}`, i]));
    const nextStatus = details.permanent ? "failed_permanent" : "pending";
    for (const item of items) {
      const mapKey = `${item.collection}:${item.docId}`;
      const prev = byKey.get(mapKey);
      byKey.set(mapKey, {
        opId: prev?.opId ?? `${ownerUid}:${item.collection}:${item.docId}`,
        ownerUid,
        collection: item.collection,
        docId: item.docId,
        operation: item.operation,
        payloadJson: JSON.stringify(item.payload),
        clientUpdatedAt: item.clientUpdatedAt,
        revision: Math.max(item.revision, prev?.revision ?? 1),
        status: nextStatus,
        attempts: (prev?.attempts ?? 0) + 1,
        nextRetryAt: details.permanent ? null : details.nextRetryAt,
        lastError: details.errorMessage,
        createdAt: prev?.createdAt ?? now,
      });
    }
    await saveOutboxStore(ownerUid, Array.from(byKey.values()));
  });
}

export function computeSyncCounters(
  outboxItems: readonly SyncOutboxItem[],
  state?: AppPersistedState,
): { pendingCount: number; failedPermanentCount: number } {
  const outboxKeys = new Set(
    outboxItems.map((i) => `${i.collection}:${i.docId}`),
  );
  let unsyncedLocalAtt = 0;
  if (state) {
    for (const rec of state.attendanceRecords) {
      if (rec.syncStatus === "pending") {
        const key = `attendanceRecords:${getAttendanceDedupKey(rec.date, rec.slotId)}`;
        if (!outboxKeys.has(key)) {
          unsyncedLocalAtt += 1;
        }
      }
    }
  }
  const failedPermanentCount = outboxItems.filter(
    (i) => i.status === "failed_permanent",
  ).length;
  return {
    pendingCount: outboxItems.length + unsyncedLocalAtt,
    failedPermanentCount,
  };
}

export async function loadHolidaySnapshots(
  ownerUid: string,
): Promise<Record<string, HolidayAttendanceSnapshot>> {
  const cached = holidaySnapshotsCacheByOwner.get(ownerUid);
  if (cached) return { ...cached };
  const raw = await AsyncStorage.getItem(
    `${HOLIDAY_SNAPSHOTS_KEY_PREFIX}${ownerUid}`,
  );
  if (!raw) {
    holidaySnapshotsCacheByOwner.set(ownerUid, {});
    return {};
  }
  const parsed =
    parseJsonSafe<Record<string, HolidayAttendanceSnapshot>>(
      raw,
      `holidaySnapshots:${ownerUid}`,
    ) ?? {};
  holidaySnapshotsCacheByOwner.set(ownerUid, parsed);
  return { ...parsed };
}

export async function saveHolidaySnapshots(
  ownerUid: string,
  snapshots: Readonly<Record<string, HolidayAttendanceSnapshot>>,
): Promise<void> {
  return enqueueSerializedWrite(async () => {
    const copy = { ...snapshots };
    await AsyncStorage.setItem(
      `${HOLIDAY_SNAPSHOTS_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(copy),
    );
    holidaySnapshotsCacheByOwner.set(ownerUid, copy);
  });
}

export async function loadUnresolvedConflicts(
  ownerUid: string,
): Promise<RecordConflictItem[]> {
  if (ownerUid === LOCAL_OWNER_UID) return [];
  const cached = conflictsCacheByOwner.get(ownerUid);
  if (cached) return [...cached];
  const raw = await AsyncStorage.getItem(`${CONFLICTS_KEY_PREFIX}${ownerUid}`);
  if (!raw) {
    conflictsCacheByOwner.set(ownerUid, []);
    return [];
  }
  const parsed =
    parseJsonSafe<RecordConflictItem[]>(raw, `conflicts:${ownerUid}`) ?? [];
  conflictsCacheByOwner.set(ownerUid, parsed);
  return [...parsed];
}

export async function saveUnresolvedConflicts(
  ownerUid: string,
  conflicts: readonly RecordConflictItem[],
): Promise<void> {
  if (ownerUid === LOCAL_OWNER_UID) return;
  return enqueueSerializedWrite(async () => {
    const copy = [...conflicts];
    await AsyncStorage.setItem(
      `${CONFLICTS_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(copy),
    );
    conflictsCacheByOwner.set(ownerUid, copy);
  });
}

export async function removeUnresolvedConflict(
  ownerUid: string,
  recordKey: string,
): Promise<void> {
  if (ownerUid === LOCAL_OWNER_UID) return;
  return enqueueSerializedWrite(async () => {
    const list = await loadUnresolvedConflicts(ownerUid);
    const filtered = list.filter((c) => c.recordKey !== recordKey);
    await AsyncStorage.setItem(
      `${CONFLICTS_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(filtered),
    );
    conflictsCacheByOwner.set(ownerUid, filtered);
  });
}

export async function loadConflictBackups(
  ownerUid: string,
): Promise<ConflictResolutionBackup[]> {
  if (ownerUid === LOCAL_OWNER_UID) return [];
  const cached = conflictBackupsCacheByOwner.get(ownerUid);
  if (cached) return [...cached];
  const raw = await AsyncStorage.getItem(
    `${CONFLICT_BACKUPS_KEY_PREFIX}${ownerUid}`,
  );
  if (!raw) {
    conflictBackupsCacheByOwner.set(ownerUid, []);
    return [];
  }
  const parsed =
    parseJsonSafe<ConflictResolutionBackup[]>(
      raw,
      `conflictBackups:${ownerUid}`,
    ) ?? [];
  conflictBackupsCacheByOwner.set(ownerUid, parsed);
  return [...parsed];
}

export async function saveConflictResolutionBackup(
  ownerUid: string,
  backup: ConflictResolutionBackup,
): Promise<void> {
  if (ownerUid === LOCAL_OWNER_UID) return;
  return enqueueSerializedWrite(async () => {
    const existing = await loadConflictBackups(ownerUid);
    const next = [backup, ...existing.filter((b) => b.id !== backup.id)].slice(
      0,
      50,
    );
    await AsyncStorage.setItem(
      `${CONFLICT_BACKUPS_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(next),
    );
    conflictBackupsCacheByOwner.set(ownerUid, next);
  });
}

export async function clearOutboxDocIfSuperseded(
  ownerUid: string,
  collectionName: SyncCollectionName,
  docId: string,
  committedRevision: number,
): Promise<void> {
  if (ownerUid === LOCAL_OWNER_UID) return;
  return enqueueSerializedWrite(async () => {
    const existing = await loadOutboxStore(ownerUid);
    const next = existing.filter(
      (item) =>
        !(
          item.collection === collectionName &&
          item.docId === docId &&
          item.revision <= committedRevision
        ),
    );
    if (next.length !== existing.length) {
      await saveOutboxStore(ownerUid, next);
    }
  });
}

/**
 * Safely merges pre-login local data into the authenticated user's offline cache
 * without deleting or losing existing attendance records, then clears the anonymous
 * 'local' bucket so other accounts cannot inherit this user's records.
 */
export async function claimLocalDataForUser(userId: string): Promise<boolean> {
  if (!userId || userId === LOCAL_OWNER_UID) return false;
  const localGuestState = await loadLocalState(LOCAL_OWNER_UID);
  if (!hasMeaningfulState(localGuestState)) {
    return false;
  }

  const userCachedState = await loadLocalState(userId);
  const deviceId = await getInstallDeviceId();
  const reconciled = reconcileStateSnapshots({
    local: userCachedState,
    remote: {
      profile: localGuestState.profile,
      settings: localGuestState.settings,
      semesters: localGuestState.semesters,
      subjects: localGuestState.subjects,
      slots: localGuestState.slots,
      attendanceRecords: localGuestState.attendanceRecords,
      holidays: localGuestState.holidays,
      exceptions: localGuestState.exceptions,
    },
    pendingOutbox: [],
    localDeviceId: deviceId,
  });

  if (reconciled.unresolvedConflicts.length > 0) {
    const existingConflicts = await loadUnresolvedConflicts(userId);
    const byKey = new Map(existingConflicts.map((c) => [c.recordKey, c]));
    for (const c of reconciled.unresolvedConflicts) {
      byKey.set(c.recordKey, c);
    }
    await saveUnresolvedConflicts(userId, Array.from(byKey.values()));
  }

  await saveLocalState(userId, userCachedState, reconciled.mergedState, {
    queueOutbox: true,
  });
  const guestHolidaySnapshots = await loadHolidaySnapshots(LOCAL_OWNER_UID);
  if (Object.keys(guestHolidaySnapshots).length > 0) {
    const userHolidaySnapshots = await loadHolidaySnapshots(userId);
    await saveHolidaySnapshots(userId, {
      ...guestHolidaySnapshots,
      ...userHolidaySnapshots,
    });
  }
  const guestNotifications = await loadUserNotifications(LOCAL_OWNER_UID);
  if (guestNotifications.length > 0) {
    const userNotifications = await loadUserNotifications(userId);
    const byId = new Map(userNotifications.map((n) => [n.id, n]));
    for (const n of guestNotifications) {
      if (!byId.has(n.id)) {
        byId.set(n.id, { ...n, userId });
      }
    }
    await saveUserNotifications(userId, Array.from(byId.values()));
  }
  await clearOwnerLocalData(LOCAL_OWNER_UID, { preserveLegacyArchive: true });
  return true;
}

export async function clearOwnerLocalData(
  ownerUid: string,
  options: { preserveLegacyArchive?: boolean } = {},
): Promise<void> {
  return enqueueSerializedWrite(async () => {
    await AsyncStorage.removeItem(`${STATE_KEY_PREFIX}${ownerUid}`);
    await AsyncStorage.removeItem(
      `${LEGACY_FALLBACK_STATE_KEY_PREFIX}${ownerUid}`,
    );
    await AsyncStorage.removeItem(`${OUTBOX_KEY_PREFIX}${ownerUid}`);
    await AsyncStorage.removeItem(`${TOMBSTONE_KEY_PREFIX}${ownerUid}`);
    await AsyncStorage.removeItem(`${CONFLICTS_KEY_PREFIX}${ownerUid}`);
    await AsyncStorage.removeItem(`${ATT_WATERMARKS_KEY_PREFIX}${ownerUid}`);
    await AsyncStorage.removeItem(`${HOLIDAY_SNAPSHOTS_KEY_PREFIX}${ownerUid}`);
    await AsyncStorage.removeItem(`${NOTIFICATIONS_KEY_PREFIX}${ownerUid}`);
    await AsyncStorage.removeItem(`${NOTIFICATION_PREFS_KEY_PREFIX}${ownerUid}`);
    await AsyncStorage.removeItem(`${META_KEY_PREFIX}${ownerUid}:lastSyncAt`);
    if (!options.preserveLegacyArchive && ownerUid === LOCAL_OWNER_UID) {
      await AsyncStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    stateCacheByOwner.delete(ownerUid);
    outboxCacheByOwner.delete(ownerUid);
    tombstonesCacheByOwner.delete(ownerUid);
    watermarksCacheByOwner.delete(ownerUid);
    holidaySnapshotsCacheByOwner.delete(ownerUid);
    notificationsCacheByOwner.delete(ownerUid);
    notificationPrefsCacheByOwner.delete(ownerUid);
    conflictsCacheByOwner.delete(ownerUid);
    conflictBackupsCacheByOwner.delete(ownerUid);
    lastSyncAtCacheByOwner.delete(ownerUid);
  });
}

export async function getLastSyncTimestamp(
  ownerUid: string,
): Promise<string | null> {
  if (ownerUid === LOCAL_OWNER_UID) return null;
  if (lastSyncAtCacheByOwner.has(ownerUid)) {
    return lastSyncAtCacheByOwner.get(ownerUid) ?? null;
  }
  const value = await AsyncStorage.getItem(
    `${META_KEY_PREFIX}${ownerUid}:lastSyncAt`,
  );
  lastSyncAtCacheByOwner.set(ownerUid, value);
  return value;
}

export async function setLastSyncTimestamp(
  ownerUid: string,
  iso: string,
): Promise<void> {
  if (ownerUid === LOCAL_OWNER_UID) return;
  return enqueueSerializedWrite(async () => {
    await AsyncStorage.setItem(`${META_KEY_PREFIX}${ownerUid}:lastSyncAt`, iso);
    lastSyncAtCacheByOwner.set(ownerUid, iso);
  });
}

export async function loadUserNotifications(
  ownerUid: string,
): Promise<AppNotification[]> {
  if (notificationsCacheByOwner.has(ownerUid)) {
    return notificationsCacheByOwner.get(ownerUid) ?? [];
  }
  const raw = await AsyncStorage.getItem(`${NOTIFICATIONS_KEY_PREFIX}${ownerUid}`);
  if (!raw) {
    notificationsCacheByOwner.set(ownerUid, []);
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    const sanitized = Array.isArray(parsed)
      ? sortNotificationsNewestFirst(
          parsed.filter(
            (n): n is AppNotification =>
              Boolean(n && typeof n.id === "string" && typeof n.title === "string" && typeof n.message === "string"),
          ),
        ).slice(0, MAX_NOTIFICATIONS)
      : [];
    notificationsCacheByOwner.set(ownerUid, sanitized);
    return sanitized;
  } catch {
    notificationsCacheByOwner.set(ownerUid, []);
    return [];
  }
}

export async function saveUserNotifications(
  ownerUid: string,
  items: readonly AppNotification[],
): Promise<AppNotification[]> {
  const sanitized = sortNotificationsNewestFirst(items).slice(0, MAX_NOTIFICATIONS);
  return enqueueSerializedWrite(async () => {
    await AsyncStorage.setItem(
      `${NOTIFICATIONS_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(sanitized),
    );
    notificationsCacheByOwner.set(ownerUid, sanitized);
    return sanitized;
  });
}

export async function loadNotificationPreferences(
  ownerUid: string,
): Promise<NotificationPreferences> {
  if (notificationPrefsCacheByOwner.has(ownerUid)) {
    return notificationPrefsCacheByOwner.get(ownerUid)!;
  }
  const raw = await AsyncStorage.getItem(
    `${NOTIFICATION_PREFS_KEY_PREFIX}${ownerUid}`,
  );
  if (!raw) {
    notificationPrefsCacheByOwner.set(ownerUid, DEFAULT_NOTIFICATION_PREFERENCES);
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    const merged: NotificationPreferences = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      attendanceReminders:
        parsed.attendanceReminders ?? DEFAULT_NOTIFICATION_PREFERENCES.attendanceReminders,
      timetableReminders:
        parsed.timetableReminders ?? DEFAULT_NOTIFICATION_PREFERENCES.timetableReminders,
      practicalReminders:
        parsed.practicalReminders ?? DEFAULT_NOTIFICATION_PREFERENCES.practicalReminders,
      attendanceWarnings:
        parsed.attendanceWarnings ?? DEFAULT_NOTIFICATION_PREFERENCES.attendanceWarnings,
      syncNotifications:
        parsed.syncNotifications ?? DEFAULT_NOTIFICATION_PREFERENCES.syncNotifications,
      appAnnouncements:
        parsed.appAnnouncements ?? DEFAULT_NOTIFICATION_PREFERENCES.appAnnouncements,
    };
    notificationPrefsCacheByOwner.set(ownerUid, merged);
    return merged;
  } catch {
    notificationPrefsCacheByOwner.set(ownerUid, DEFAULT_NOTIFICATION_PREFERENCES);
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
}

export async function saveNotificationPreferences(
  ownerUid: string,
  prefs: NotificationPreferences,
): Promise<NotificationPreferences> {
  return enqueueSerializedWrite(async () => {
    await AsyncStorage.setItem(
      `${NOTIFICATION_PREFS_KEY_PREFIX}${ownerUid}`,
      JSON.stringify(prefs),
    );
    notificationPrefsCacheByOwner.set(ownerUid, prefs);
    return prefs;
  });
}
