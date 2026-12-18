import type {
  AcademicHoliday,
  AppPersistedState,
  AppSettings,
  AttendanceRecord,
  AttendanceStatus,
  RecordConflictItem,
  Semester,
  StudentProfile,
  Subject,
  SyncCollectionName,
  SyncOutboxItem,
  TimetableException,
  TimetableSlot,
} from '@/types/domain';

export function stripKnownDemoArtifacts(state: AppPersistedState): AppPersistedState {
  const isDemoProfile =
    state.profile?.id === 'demo-profile' || state.profile?.studentName === 'Maya Demo';
  const isDemoSemester = (semesterId?: string | null) => semesterId === 'sem-demo-1';

  return {
    ...state,
    profile: isDemoProfile ? null : state.profile,
    semesters: state.semesters.filter((s) => !isDemoSemester(s.id)),
    subjects: state.subjects.filter((s) => !isDemoSemester(s.semesterId)),
    slots: state.slots.filter((s) => !isDemoSemester(s.semesterId)),
    attendanceRecords: state.attendanceRecords.filter((r) => !isDemoSemester(r.semesterId)),
    holidays: state.holidays.filter((h) => !isDemoSemester(h.semesterId)),
    exceptions: state.exceptions.filter((e) => !isDemoSemester(e.semesterId)),
  };
}

export function getAttendanceDedupKey(dateISO: string, slotId: string): string {
  return `${dateISO.trim()}__${slotId.trim()}`;
}

export function getDeterministicAttendanceId(
  dateISO: string,
  slotId: string,
  subjectCode?: string | null,
): string {
  const base = getAttendanceDedupKey(dateISO, slotId);
  const cleanCode = subjectCode?.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleanCode ? `${base}__${cleanCode}` : base;
}

export function compareIsoTimestamps(a?: string | null, b?: string | null): number {
  const ta = a ? Date.parse(a) : Number.NaN;
  const tb = b ? Date.parse(b) : Number.NaN;
  const va = Number.isFinite(ta) ? ta : 0;
  const vb = Number.isFinite(tb) ? tb : 0;
  if (va === vb) return 0;
  return va > vb ? 1 : -1;
}

const STATUS_PRIORITY: Readonly<Record<AttendanceStatus, number>> = {
  PRESENT: 4,
  ABSENT: 3,
  CANCELLED: 2,
  NOT_MARKED: 1,
};

function getRecordRevision(rec: AttendanceRecord): number {
  return rec.revision ?? (rec.editCount ?? 0) + 1;
}

function chooseNewerAttendanceRecord(
  current: AttendanceRecord,
  candidate: AttendanceRecord,
): { winner: AttendanceRecord; hadConflict: boolean } {
  const currentServerCmp = compareIsoTimestamps(
    candidate.serverUpdatedAt,
    current.serverUpdatedAt,
  );
  const statusDiffers =
    current.status !== candidate.status ||
    Boolean(current.deletedAt) !== Boolean(candidate.deletedAt);

  if (current.serverUpdatedAt && candidate.serverUpdatedAt && currentServerCmp !== 0) {
    return {
      winner: currentServerCmp > 0 ? candidate : current,
      hadConflict: statusDiffers,
    };
  }

  const revA = getRecordRevision(current);
  const revB = getRecordRevision(candidate);
  if (revA !== revB) {
    return {
      winner: revB > revA ? candidate : current,
      hadConflict: statusDiffers,
    };
  }

  const timeCmp = compareIsoTimestamps(candidate.updatedAt, current.updatedAt);
  if (timeCmp !== 0) {
    return {
      winner: timeCmp > 0 ? candidate : current,
      hadConflict: statusDiffers,
    };
  }

  const currentPri = STATUS_PRIORITY[current.status] ?? 0;
  const candidatePri = STATUS_PRIORITY[candidate.status] ?? 0;
  return {
    winner: candidatePri > currentPri ? candidate : current,
    hadConflict: statusDiffers,
  };
}

export function deduplicateAttendanceRecords(
  records: readonly AttendanceRecord[],
): AttendanceRecord[] {
  const map = new Map<string, AttendanceRecord>();
  for (const rec of records) {
    if (!rec.date || !rec.slotId || rec.deletedAt) continue;
    const key = getAttendanceDedupKey(rec.date, rec.slotId);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, rec);
      continue;
    }
    map.set(key, chooseNewerAttendanceRecord(existing, rec).winner);
  }
  return Array.from(map.values());
}

export interface RemoteCloudSnapshot {
  profile: StudentProfile | null;
  settings: AppSettings | null;
  semesters: Semester[];
  subjects: Subject[];
  slots: TimetableSlot[];
  attendanceRecords: AttendanceRecord[];
  holidays: AcademicHoliday[];
  exceptions: TimetableException[];
  lastSyncedAt?: string | null;
}

export interface ReconcileResult {
  mergedState: AppPersistedState;
  deletedIds: Record<Exclude<SyncCollectionName, 'profile' | 'settings'>, string[]>;
  conflictsResolved: number;
  unresolvedConflicts: RecordConflictItem[];
  dirtyCollections: {
    profile: boolean;
    settings: boolean;
    semesters: Semester[];
    subjects: Subject[];
    slots: TimetableSlot[];
    attendanceRecords: AttendanceRecord[];
    holidays: AcademicHoliday[];
    exceptions: TimetableException[];
  };
}

interface ReconcileEntityOptions<T extends { id: string; updatedAt?: string; deletedAt?: string }> {
  localItems: readonly T[];
  remoteItems: readonly T[];
  pendingCollectionKeys: ReadonlySet<string>;
  getKey?: (item: T) => string;
}

const SYNC_META_KEYS = new Set([
  'ownerUid',
  'cloudSyncedAt',
  'deviceId',
  'revision',
  'baseRevision',
  'lastSyncedRev',
  'syncStatus',
  'serverUpdatedAt',
]);

function stripSyncMetadataForCompare(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SYNC_META_KEYS.has(key) || val === undefined || val === null) continue;
    out[key] = val;
  }
  return out;
}

function stableEntityEqual(a: unknown, b: unknown): boolean {
  const cleanA = stripSyncMetadataForCompare(a);
  const cleanB = stripSyncMetadataForCompare(b);
  const keysA = Object.keys(cleanA);
  const keysB = Object.keys(cleanB);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (cleanA[k] !== cleanB[k]) return false;
  }
  return true;
}

function defaultEntityWinner<T extends { updatedAt?: string; deletedAt?: string }>(
  local: T,
  remote: T,
): { winner: T; hadConflict: boolean } {
  const localTime =
    local.deletedAt && compareIsoTimestamps(local.deletedAt, local.updatedAt) > 0
      ? local.deletedAt
      : local.updatedAt;
  const remoteTime =
    remote.deletedAt && compareIsoTimestamps(remote.deletedAt, remote.updatedAt) > 0
      ? remote.deletedAt
      : remote.updatedAt;

  const cmp = compareIsoTimestamps(localTime, remoteTime);
  const diff = !stableEntityEqual(local, remote);
  if (cmp >= 0) {
    return { winner: local, hadConflict: diff && cmp === 0 };
  }
  return { winner: remote, hadConflict: diff };
}

function getEntityRevision(entity: unknown): number {
  if (!entity || typeof entity !== 'object') return 1;
  const rev = (entity as { revision?: unknown }).revision;
  return typeof rev === 'number' && Number.isFinite(rev) && rev >= 1 ? Math.trunc(rev) : 1;
}

function preserveEntityMeta<T extends { createdAt?: string; revision?: number }>(
  winner: T,
  remote: T | undefined,
  bumpForPush: boolean,
): T {
  const localRev = getEntityRevision(winner);
  const remoteRev = remote ? getEntityRevision(remote) : 0;
  const nextRevision = bumpForPush
    ? remoteRev > 0
      ? Math.max(localRev, remoteRev + 1)
      : localRev
    : Math.max(localRev, remoteRev);
  const preservedCreatedAt =
    remote?.createdAt && typeof remote.createdAt === 'string'
      ? remote.createdAt
      : winner.createdAt;
  return {
    ...winner,
    ...(preservedCreatedAt !== undefined ? { createdAt: preservedCreatedAt } : {}),
    revision: nextRevision,
  };
}

function reconcileEntityList<
  T extends { id: string; createdAt?: string; updatedAt?: string; revision?: number; deletedAt?: string },
>(
  options: ReconcileEntityOptions<T>,
): {
  active: T[];
  deletedKeys: string[];
  toPush: T[];
  conflictsResolved: number;
} {
  const getKey = options.getKey ?? ((item: T) => item.id);

  const localMap = new Map<string, T>();
  for (const item of options.localItems) {
    localMap.set(getKey(item), item);
  }

  const remoteMap = new Map<string, T>();
  for (const item of options.remoteItems) {
    remoteMap.set(getKey(item), item);
  }

  const allKeys = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const active: T[] = [];
  const deletedKeys: string[] = [];
  const toPush: T[] = [];
  let conflictsResolved = 0;

  for (const key of allKeys) {
    const local = localMap.get(key);
    const remote = remoteMap.get(key);
    const isPendingLocal = options.pendingCollectionKeys.has(key);

    if (local && !remote) {
      const normalizedLocal = preserveEntityMeta(local, undefined, false);
      if (normalizedLocal.deletedAt) {
        deletedKeys.push(key);
        if (isPendingLocal) {
          toPush.push(normalizedLocal);
        }
      } else {
        active.push(normalizedLocal);
        toPush.push(normalizedLocal);
      }
      continue;
    }

    if (!local && remote) {
      const normalizedRemote = preserveEntityMeta(remote, remote, false);
      if (normalizedRemote.deletedAt) {
        deletedKeys.push(key);
      } else {
        active.push(normalizedRemote);
      }
      continue;
    }

    if (local && remote) {
      const result = defaultEntityWinner(local, remote);
      const winner = result.winner;
      if (result.hadConflict) {
        conflictsResolved += 1;
      }

      const needsPush =
        winner === local &&
        (isPendingLocal || result.hadConflict || !stableEntityEqual(local, remote));
      const mergedItem = preserveEntityMeta(winner, remote, needsPush);

      if (needsPush) {
        toPush.push(mergedItem);
      }

      if (mergedItem.deletedAt) {
        deletedKeys.push(key);
      } else {
        active.push(mergedItem);
      }
    }
  }

  return { active, deletedKeys, toPush, conflictsResolved };
}

function reconcileAttendanceWithRevision(params: {
  localItems: readonly AttendanceRecord[];
  remoteItems: readonly AttendanceRecord[];
  pendingKeys: ReadonlySet<string>;
  localDeviceId?: string;
  nowISO: string;
}): {
  active: AttendanceRecord[];
  deletedKeys: string[];
  toPush: AttendanceRecord[];
  conflictsResolved: number;
  unresolvedConflicts: RecordConflictItem[];
} {
  const localMap = new Map<string, AttendanceRecord>();
  for (const rec of params.localItems) {
    localMap.set(getAttendanceDedupKey(rec.date, rec.slotId), rec);
  }

  const remoteMap = new Map<string, AttendanceRecord>();
  for (const rec of params.remoteItems) {
    remoteMap.set(getAttendanceDedupKey(rec.date, rec.slotId), rec);
  }

  const allKeys = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const active: AttendanceRecord[] = [];
  const deletedKeys: string[] = [];
  const toPush: AttendanceRecord[] = [];
  const unresolvedConflicts: RecordConflictItem[] = [];
  let conflictsResolved = 0;

  for (const key of allKeys) {
    const local = localMap.get(key);
    const remote = remoteMap.get(key);
    const isPendingLocal = params.pendingKeys.has(key);

    if (local && !remote) {
      if (local.deletedAt) {
        deletedKeys.push(key);
        if (isPendingLocal) toPush.push(local);
      } else {
        const prepared: AttendanceRecord = {
          ...local,
          revision: getRecordRevision(local),
          lastSyncedRev: local.lastSyncedRev ?? local.baseRevision ?? 0,
          deviceId: local.deviceId || params.localDeviceId,
        };
        active.push(prepared);
        toPush.push(prepared);
      }
      continue;
    }

    if (!local && remote) {
      if (remote.deletedAt) {
        deletedKeys.push(key);
      } else {
        const rev = getRecordRevision(remote);
        active.push({
          ...remote,
          revision: rev,
          baseRevision: rev,
          lastSyncedRev: rev,
          syncStatus: 'synced',
        });
      }
      continue;
    }

    if (local && remote) {
      const localRev = getRecordRevision(local);
      const remoteRev = getRecordRevision(remote);
      const bothSoftDeleted = Boolean(local.deletedAt) && Boolean(remote.deletedAt);
      if (bothSoftDeleted) {
        const winnerRev = Math.max(localRev, remoteRev);
        const winner = remoteRev >= localRev ? remote : local;
        deletedKeys.push(key);
        conflictsResolved += 1;
        if (localRev > remoteRev) {
          toPush.push({
            ...winner,
            revision: winnerRev,
            baseRevision: remoteRev,
            lastSyncedRev: Math.max(local.lastSyncedRev ?? 0, remoteRev),
            deletedAt: local.deletedAt ?? remote.deletedAt,
            syncStatus: 'pending',
          });
        }
        continue;
      }

      const lastSyncedRev =
        !isPendingLocal && local.syncStatus === 'synced'
          ? Math.max(local.lastSyncedRev ?? 0, local.baseRevision ?? 0, localRev)
          : (local.lastSyncedRev ?? local.baseRevision ?? 0);

      const localChangedSinceSync =
        isPendingLocal ||
        local.syncStatus === 'pending' ||
        local.syncStatus === 'conflict' ||
        (local.syncStatus !== 'synced' && localRev > lastSyncedRev);

      const remoteChangedSinceSync = remoteRev > lastSyncedRev;

      const sameDeviceOrigin = Boolean(
        local.deviceId && remote.deviceId && local.deviceId === remote.deviceId,
      );

      // Fast-forward #1 (Local -> Cloud): local is strictly ahead while cloud
      // has not moved beyond lastSyncedRev — auto-push without raising a conflict.
      if (localRev > remoteRev && remoteRev === lastSyncedRev) {
        if (local.deletedAt) {
          deletedKeys.push(key);
          toPush.push({
            ...local,
            revision: localRev,
            baseRevision: remoteRev,
            lastSyncedRev,
            syncStatus: 'pending',
          });
        } else {
          const nextLocal: AttendanceRecord = {
            ...local,
            revision: localRev,
            baseRevision: remoteRev,
            lastSyncedRev,
            syncStatus: 'pending',
          };
          active.push(nextLocal);
          toPush.push(nextLocal);
        }
        continue;
      }

      // Fast-forward #2 (Cloud -> Local): local unchanged since lastSyncedRev
      if (!localChangedSinceSync) {
        if (remote.deletedAt) {
          deletedKeys.push(key);
        } else {
          active.push({
            ...remote,
            revision: remoteRev,
            baseRevision: remoteRev,
            lastSyncedRev: remoteRev,
            syncStatus: 'synced',
          });
        }
        continue;
      }

      // Same device monotonically ahead, or remote unchanged since lastSyncedRev
      const sameDeviceLocalAhead =
        sameDeviceOrigin &&
        (localRev > remoteRev ||
          (localRev === remoteRev &&
            compareIsoTimestamps(local.updatedAt, remote.updatedAt) >= 0));

      if (!remoteChangedSinceSync || sameDeviceLocalAhead) {
        const bumpedRev = Math.max(localRev, remoteRev + (localRev === remoteRev ? 0 : 1));
        if (local.deletedAt) {
          deletedKeys.push(key);
          toPush.push({
            ...local,
            revision: bumpedRev,
            baseRevision: remoteRev,
            lastSyncedRev,
            syncStatus: 'pending',
          });
        } else {
          const nextLocal: AttendanceRecord = {
            ...local,
            revision: bumpedRev,
            baseRevision: remoteRev,
            lastSyncedRev,
            syncStatus: 'pending',
          };
          active.push(nextLocal);
          toPush.push(nextLocal);
        }
        continue;
      }

      // Both local and cloud changed since lastSyncedRev
      const sameOutcome =
        local.status === remote.status &&
        Boolean(local.deletedAt) === Boolean(remote.deletedAt);

      if (sameOutcome) {
        const mergedRev = Math.max(localRev, remoteRev);
        conflictsResolved += 1;
        if (remote.deletedAt) {
          deletedKeys.push(key);
        } else {
          active.push({
            ...remote,
            revision: mergedRev,
            baseRevision: mergedRev,
            lastSyncedRev: mergedRev,
            syncStatus: 'synced',
          });
        }
        continue;
      }

      // True concurrent conflict with diverging status across devices:
      // Pick safe temporary display record WITHOUT silently wiping the other device's copy.
      const { winner } = chooseNewerAttendanceRecord(local, remote);
      const activeWinner: AttendanceRecord = {
        ...(winner.deletedAt ? remote : winner),
        revision: Math.max(localRev, remoteRev),
        baseRevision: remoteRev,
        lastSyncedRev,
        syncStatus: 'conflict',
      };

      if (!activeWinner.deletedAt) {
        active.push(activeWinner);
      } else {
        deletedKeys.push(key);
      }

      unresolvedConflicts.push({
        recordKey: key,
        date: local.date || remote.date,
        slotId: local.slotId || remote.slotId,
        subjectId: local.subjectId || remote.subjectId,
        semesterId: local.semesterId || remote.semesterId,
        subjectCode: local.subjectCode ?? remote.subjectCode,
        subjectName: local.subjectName ?? remote.subjectName,
        localRecord: local,
        remoteRecord: remote,
        detectedAt: params.nowISO,
      });
    }
  }

  return { active, deletedKeys, toPush, conflictsResolved, unresolvedConflicts };
}

/**
 * Returns true only when BOTH local and cloud diverged after lastSyncedRev
 * with differing attendance outcomes across distinct origins.
 */
export function isTrueDivergentConflict(conflict: RecordConflictItem): boolean {
  const local = conflict.localRecord;
  const remote = conflict.remoteRecord;
  const localRev = getRecordRevision(local);
  const remoteRev = getRecordRevision(remote);
  const lastSyncedRev = local.lastSyncedRev ?? local.baseRevision ?? 0;

  // Auto-resolve if both Local and Cloud are soft-deleted regardless of inner status label
  if (Boolean(local.deletedAt) && Boolean(remote.deletedAt)) {
    return false;
  }
  // If local had already synced (no pending unsynced edit, e.g. an older synced tombstone
  // superseded later by another device), auto-fast-forward instead of raising a conflict.
  if (local.syncStatus === 'synced') {
    return false;
  }
  if (localRev > remoteRev && remoteRev <= lastSyncedRev) {
    return false;
  }
  if (
    local.deviceId &&
    remote.deviceId &&
    local.deviceId === remote.deviceId &&
    (localRev >= remoteRev || compareIsoTimestamps(local.updatedAt, remote.updatedAt) === 0)
  ) {
    return false;
  }

  const localChanged =
    localRev > lastSyncedRev ||
    local.syncStatus === 'pending' ||
    local.syncStatus === 'conflict';
  const remoteChanged = remoteRev > lastSyncedRev;
  const outcomeDiffers =
    local.status !== remote.status || Boolean(local.deletedAt) !== Boolean(remote.deletedAt);
  return localChanged && remoteChanged && outcomeDiffers;
}

export function resolveConflictChoice(params: {
  conflict: RecordConflictItem;
  choice: 'local' | 'remote';
  deviceId: string;
  nowISO?: string;
}): AttendanceRecord {
  const nowISO = params.nowISO ?? new Date().toISOString();
  const localRev = getRecordRevision(params.conflict.localRecord);
  const remoteRev = getRecordRevision(params.conflict.remoteRecord);
  const base =
    params.choice === 'local' ? params.conflict.localRecord : params.conflict.remoteRecord;
  const { deletedAt: baseDeletedAt, ...restBase } = base;

  return {
    ...restBase,
    revision: Math.max(localRev, remoteRev) + 1,
    baseRevision: remoteRev,
    lastSyncedRev: remoteRev,
    deviceId: params.deviceId,
    updatedAt: nowISO,
    editCount: (base.editCount ?? 0) + 1,
    syncStatus: 'pending',
    ...(baseDeletedAt ? { deletedAt: baseDeletedAt } : {}),
  };
}

export type SyncFailureClass = 'transient' | 'auth' | 'permanent';

export function isPermissionDeniedError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code).toLowerCase()
      : '';
  return code.includes('permission-denied');
}

export function classifyFirestoreSyncError(
  error: unknown,
  context?: { operation?: 'read' | 'write' | 'listen' },
): {
  kind: SyncFailureClass;
  message: string;
  code?: string;
} {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message : String(error ?? 'Sync error');

  if (
    code.includes('unauthenticated') ||
    code.includes('auth/user-token-expired') ||
    code.includes('auth/invalid-user-token') ||
    code.includes('auth/user-disabled') ||
    code.includes('auth/user-not-found')
  ) {
    return {
      kind: 'auth',
      code: code || 'unauthenticated',
      message: 'Please sign in again to resume cloud sync; local data is safe.',
    };
  }

  if (code.includes('permission-denied')) {
    const actionLabel =
      context?.operation === 'read' || context?.operation === 'listen'
        ? 'Cloud denied read access'
        : 'Cloud rejected write';
    return {
      kind: 'permanent',
      code: code || 'permission-denied',
      message:
        `${actionLabel} (permission-denied). Check your sign-in session and account permissions; local data remains safe.`,
    };
  }

  if (code.includes('invalid-argument')) {
    const fieldHint =
      typeof error === 'object' &&
      error !== null &&
      'field' in error &&
      typeof (error as { field?: unknown }).field === 'string'
        ? ` Field: ${(error as { field: string }).field}.`
        : '';
    return {
      kind: 'permanent',
      code: code || 'invalid-argument',
      message: `Cloud rejected write (invalid-argument).${fieldHint} Local data remains safe.`,
    };
  }

  if (
    code.includes('failed-precondition') ||
    code.includes('out-of-range') ||
    code.includes('data-loss')
  ) {
    return {
      kind: 'permanent',
      code: code || 'validation',
      message: `Cloud rejected write (${code || 'validation'}). Local data remains safe.`,
    };
  }

  return {
    kind: 'transient',
    code: code || undefined,
    message: msg || 'Network unavailable. Changes remain queued locally.',
  };
}

export function isValidationSyncErrorMessage(message?: string | null): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('invalid-argument') ||
    lower.includes('failed-precondition') ||
    lower.includes('out-of-range') ||
    lower.includes('validation')
  );
}

export const MAX_OUTBOX_AUTO_ATTEMPTS = 8;

export function computeBackoffDelayMs(attempts: number): number {
  const safeAttempts = Math.max(1, attempts);
  const baseMs = 15_000;
  const maxMs = 15 * 60 * 1000;
  return Math.min(baseMs * Math.pow(2, safeAttempts - 1), maxMs);
}

export interface AttendanceWatermarkEntry {
  id: string;
  semesterId?: string;
  subjectId?: string;
  createdAt?: string;
  revision: number;
  baseRevision: number;
  lastSyncedRev: number;
  editCount: number;
  deletedAt?: string;
}

export function reconcileStateSnapshots(params: {
  local: AppPersistedState;
  remote: RemoteCloudSnapshot;
  pendingOutbox: readonly SyncOutboxItem[];
  localTombstones?: Partial<Record<Exclude<SyncCollectionName, 'profile' | 'settings'>, Record<string, string>>>;
  localWatermarks?: Record<string, AttendanceWatermarkEntry>;
  localDeviceId?: string;
  nowISO?: string;
}): ReconcileResult {
  const { local, remote, pendingOutbox, localTombstones } = params;
  const nowISO = params.nowISO ?? new Date().toISOString();
  const pendingByCollection = new Map<SyncCollectionName, Set<string>>();
  for (const item of pendingOutbox) {
    const set = pendingByCollection.get(item.collection) ?? new Set<string>();
    set.add(item.docId);
    pendingByCollection.set(item.collection, set);
  }

  const getPending = (name: SyncCollectionName): ReadonlySet<string> =>
    pendingByCollection.get(name) ?? new Set<string>();

  const attachTombstones = <T extends { id: string; updatedAt?: string; deletedAt?: string }>(
    items: readonly T[],
    collection: Exclude<SyncCollectionName, 'profile' | 'settings'>,
    makeStub: (id: string, deletedAt: string) => T,
  ): T[] => {
    const tombstoneMap = localTombstones?.[collection] ?? {};
    const byKey = new Map<string, T>();
    for (const item of items) {
      byKey.set(item.id, item);
    }
    for (const [id, deletedAt] of Object.entries(tombstoneMap)) {
      if (!byKey.has(id)) {
        byKey.set(id, makeStub(id, deletedAt));
      }
    }
    return Array.from(byKey.values());
  };

  let conflictsResolved = 0;

  let mergedProfile: StudentProfile | null = local.profile;
  let dirtyProfile = false;
  if (local.profile && remote.profile) {
    const cmp = compareIsoTimestamps(local.profile.updatedAt, remote.profile.updatedAt);
    if (cmp >= 0) {
      if (cmp === 0 && !stableEntityEqual(local.profile, remote.profile)) {
        conflictsResolved += 1;
      }
      if (
        getPending('profile').size > 0 ||
        cmp > 0 ||
        (cmp === 0 && !stableEntityEqual(local.profile, remote.profile))
      ) {
        dirtyProfile = true;
      }
      mergedProfile = preserveEntityMeta(local.profile, remote.profile, dirtyProfile);
    } else {
      mergedProfile = preserveEntityMeta(remote.profile, remote.profile, false);
      if (getPending('profile').size > 0) {
        conflictsResolved += 1;
      }
    }
  } else if (local.profile && !remote.profile) {
    mergedProfile = preserveEntityMeta(local.profile, undefined, false);
    dirtyProfile = true;
  } else if (!local.profile && remote.profile) {
    mergedProfile = preserveEntityMeta(remote.profile, remote.profile, false);
  }

  let mergedSettings: AppSettings = local.settings;
  let dirtySettings = false;
  if (remote.settings) {
    const cmp = compareIsoTimestamps(local.settings.updatedAt, remote.settings.updatedAt);
    const settingsChanged =
      getPending('settings').size > 0 || !stableEntityEqual(local.settings, remote.settings);
    if (cmp > 0 || (cmp === 0 && settingsChanged)) {
      dirtySettings = true;
      mergedSettings = {
        ...local.settings,
        updatedAt: local.settings.updatedAt ?? remote.settings.updatedAt ?? nowISO,
        revision: Math.max(
          getEntityRevision(local.settings),
          getEntityRevision(remote.settings) + 1,
        ),
      };
    } else if (cmp < 0) {
      mergedSettings = {
        ...local.settings,
        ...remote.settings,
        revision: Math.max(
          getEntityRevision(local.settings),
          getEntityRevision(remote.settings),
        ),
      };
      if (getPending('settings').size > 0) {
        conflictsResolved += 1;
      }
    } else {
      mergedSettings = {
        ...local.settings,
        updatedAt: local.settings.updatedAt ?? remote.settings.updatedAt,
        revision: Math.max(
          getEntityRevision(local.settings),
          getEntityRevision(remote.settings),
        ),
      };
    }
  } else if (getPending('settings').size > 0 || local.settings.updatedAt) {
    dirtySettings = true;
    mergedSettings = {
      ...local.settings,
      updatedAt: local.settings.updatedAt ?? nowISO,
      revision: getEntityRevision(local.settings),
    };
  }

  const semestersRes = reconcileEntityList({
    localItems: attachTombstones(local.semesters, 'semesters', (id, deletedAt) => ({
      id,
      name: '',
      startDate: '2026-01-01',
      endDate: '2026-01-01',
      isActive: false,
      createdAt: deletedAt,
      updatedAt: deletedAt,
      deletedAt,
    })),
    remoteItems: remote.semesters,
    pendingCollectionKeys: getPending('semesters'),
  });

  const subjectsRes = reconcileEntityList({
    localItems: attachTombstones(local.subjects, 'subjects', (id, deletedAt) => ({
      id,
      semesterId: '',
      code: '',
      name: '',
      color: '#102442',
      createdAt: deletedAt,
      updatedAt: deletedAt,
      deletedAt,
    })),
    remoteItems: remote.subjects,
    pendingCollectionKeys: getPending('subjects'),
  });

  const slotsRes = reconcileEntityList({
    localItems: attachTombstones(local.slots, 'timetableSlots', (id, deletedAt) => ({
      id,
      semesterId: '',
      subjectId: '',
      dayOfWeek: 1 as const,
      startTime: '00:00',
      endTime: '00:00',
      createdAt: deletedAt,
      updatedAt: deletedAt,
      deletedAt,
    })),
    remoteItems: remote.slots,
    pendingCollectionKeys: getPending('timetableSlots'),
  });

  const attendanceWithTombstones: AttendanceRecord[] = (() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of local.attendanceRecords) {
      map.set(getAttendanceDedupKey(r.date, r.slotId), r);
    }
    const pendingAttDeletes = new Map<string, { item: SyncOutboxItem; payload?: Partial<AttendanceRecord> }>();
    for (const item of pendingOutbox) {
      if (item.collection === 'attendanceRecords' && item.operation === 'delete') {
        let parsed: Partial<AttendanceRecord> | undefined;
        if (item.payloadJson) {
          try {
            parsed = JSON.parse(item.payloadJson) as Partial<AttendanceRecord>;
          } catch (err) {
            console.warn('[SyncEngine] Corrupt outbox delete payloadJson:', item.opId, err);
            parsed = undefined;
          }
        }
        pendingAttDeletes.set(item.docId, { item, payload: parsed });
      }
    }
    const tombstones = localTombstones?.attendanceRecords ?? {};
    for (const [dedupKey, deletedAt] of Object.entries(tombstones)) {
      if (!map.has(dedupKey)) {
        const [date = '', slotId = ''] = dedupKey.split('__');
        const pendingDel = pendingAttDeletes.get(dedupKey);
        const p = pendingDel?.payload;
        const wm = params.localWatermarks?.[dedupKey];
        const rev = Math.max(
          pendingDel?.item.revision ?? 0,
          p?.revision ?? 0,
          wm?.revision ?? 0,
          1,
        );
        const syncedBaseRev = pendingDel
          ? (p?.baseRevision ?? wm?.baseRevision ?? Math.max(0, rev - 1))
          : rev;
        const syncedWatermarkRev = pendingDel
          ? (p?.lastSyncedRev ?? wm?.lastSyncedRev ?? Math.max(0, rev - 1))
          : rev;
        map.set(dedupKey, {
          id: p?.id ?? wm?.id ?? getDeterministicAttendanceId(date, slotId, p?.subjectCode),
          semesterId: p?.semesterId || wm?.semesterId || '',
          subjectId: p?.subjectId || wm?.subjectId || '',
          slotId,
          date,
          status: 'NOT_MARKED',
          slotType: p?.slotType,
          startTime: p?.startTime,
          endTime: p?.endTime,
          subjectCode: p?.subjectCode,
          subjectName: p?.subjectName,
          markedAt: p?.markedAt ?? deletedAt,
          createdAt: p?.createdAt ?? wm?.createdAt ?? p?.markedAt ?? deletedAt,
          updatedAt: deletedAt,
          editCount: Math.max(p?.editCount ?? 0, wm?.editCount ?? 0),
          revision: rev,
          baseRevision: syncedBaseRev,
          lastSyncedRev: syncedWatermarkRev,
          deviceId: p?.deviceId ?? params.localDeviceId,
          syncStatus: pendingDel ? 'pending' : 'synced',
          deletedAt,
        });
      }
    }
    return Array.from(map.values());
  })();

  const attendanceRes = reconcileAttendanceWithRevision({
    localItems: attendanceWithTombstones,
    remoteItems: remote.attendanceRecords,
    pendingKeys: getPending('attendanceRecords'),
    localDeviceId: params.localDeviceId,
    nowISO,
  });

  const holidaysRes = reconcileEntityList({
    localItems: attachTombstones(local.holidays, 'holidays', (id, deletedAt) => ({
      id,
      semesterId: '',
      date: '',
      title: '',
      createdAt: deletedAt,
      updatedAt: deletedAt,
      deletedAt,
    })),
    remoteItems: remote.holidays,
    pendingCollectionKeys: getPending('holidays'),
  });

  const exceptionsRes = reconcileEntityList({
    localItems: attachTombstones(local.exceptions, 'exceptions', (id, deletedAt) => ({
      id,
      semesterId: '',
      date: '',
      type: 'cancelled' as const,
      createdAt: deletedAt,
      updatedAt: deletedAt,
      deletedAt,
    })),
    remoteItems: remote.exceptions,
    pendingCollectionKeys: getPending('exceptions'),
  });

  conflictsResolved +=
    semestersRes.conflictsResolved +
    subjectsRes.conflictsResolved +
    slotsRes.conflictsResolved +
    attendanceRes.conflictsResolved +
    holidaysRes.conflictsResolved +
    exceptionsRes.conflictsResolved;

  const activeHolidaysDeduped = (() => {
    const byKey = new Map<string, AcademicHoliday>();
    for (const h of holidaysRes.active) {
      if (h.deletedAt) continue;
      const key = `${h.semesterId || ''}__${h.date}`;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, h);
        continue;
      }
      if (compareIsoTimestamps(h.updatedAt ?? h.createdAt, existing.updatedAt ?? existing.createdAt) >= 0) {
        byKey.set(key, h);
      }
    }
    return Array.from(byKey.values());
  })();

  const cleanMerged = stripKnownDemoArtifacts({
    version: 1,
    profile: mergedProfile,
    semesters: semestersRes.active,
    subjects: subjectsRes.active,
    slots: slotsRes.active,
    attendanceRecords: deduplicateAttendanceRecords(attendanceRes.active),
    holidays: activeHolidaysDeduped,
    exceptions: exceptionsRes.active,
    settings: mergedSettings,
  });

  return {
    mergedState: cleanMerged,
    deletedIds: {
      semesters: semestersRes.deletedKeys,
      subjects: subjectsRes.deletedKeys,
      timetableSlots: slotsRes.deletedKeys,
      attendanceRecords: attendanceRes.deletedKeys,
      holidays: holidaysRes.deletedKeys,
      exceptions: exceptionsRes.deletedKeys,
    },
    conflictsResolved,
    unresolvedConflicts: attendanceRes.unresolvedConflicts,
    dirtyCollections: {
      profile: Boolean(cleanMerged.profile) && dirtyProfile,
      settings: dirtySettings,
      semesters: semestersRes.toPush.filter((s) => s.id !== 'sem-demo-1'),
      subjects: subjectsRes.toPush.filter((s) => s.semesterId !== 'sem-demo-1'),
      slots: slotsRes.toPush.filter((s) => s.semesterId !== 'sem-demo-1'),
      attendanceRecords: attendanceRes.toPush.filter((r) => r.semesterId !== 'sem-demo-1'),
      holidays: holidaysRes.toPush.filter((h) => h.semesterId !== 'sem-demo-1'),
      exceptions: exceptionsRes.toPush.filter((e) => e.semesterId !== 'sem-demo-1'),
    },
  };
}
