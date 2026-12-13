import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';

import { getFirebaseAuth, getFirebaseFirestore } from '@/config/firebase';
import {
  clearOutboxDocIfSuperseded,
  enqueueSlotWrite,
  getInstallDeviceId,
  getLastSyncTimestamp,
  loadAttendanceWatermarks,
  loadLocalState,
  loadLocalTombstones,
  loadOutboxItems,
  loadReadyOutboxItems,
  loadUnresolvedConflicts,
  markOutboxItemsCompleted,
  markOutboxItemsInFlight,
  recordOutboxRetryFailure,
  replaceMergedLocalState,
  saveUnresolvedConflicts,
  setLastSyncTimestamp,
  type OutboxCommitRef,
} from '@/services/localDb';
import {
  classifyFirestoreSyncError,
  computeBackoffDelayMs,
  getAttendanceDedupKey,
  isTrueDivergentConflict,
  MAX_OUTBOX_AUTO_ATTEMPTS,
  reconcileStateSnapshots,
  type RemoteCloudSnapshot,
} from '@/services/syncEngine';
import type {
  AcademicHoliday,
  AppPersistedState,
  AppSettings,
  AttendanceRecord,
  RecordConflictItem,
  Semester,
  StudentProfile,
  Subject,
  SyncCollectionName,
  SyncOutboxItem,
  TimetableException,
  TimetableSlot,
} from '@/types/domain';

const BATCH_LIMIT = 400;
let activeSyncPromise: Promise<SyncRunResult> | null = null;
let lastLocalCloudWriteAtMs = 0;

export class SyncAuthRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncAuthRequiredError';
  }
}

export interface SyncRunResult {
  mergedState: AppPersistedState;
  conflictsResolved: number;
  unresolvedConflicts: RecordConflictItem[];
  pushedCount: number;
  syncedAt: string;
}

/**
 * Recursively strips `undefined` properties because Cloud Firestore rejects undefined values.
 */
export function stripUndefinedFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedFields(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[key] = stripUndefinedFields(v);
      }
    }
    return out as T;
  }
  return value;
}

function resolveDocRef(
  db: Firestore,
  userId: string,
  collectionName: SyncCollectionName,
  docId: string,
) {
  if (collectionName === 'profile') {
    return doc(db, 'users', userId, 'meta', 'profile');
  }
  if (collectionName === 'settings') {
    return doc(db, 'users', userId, 'meta', 'settings');
  }
  return doc(db, 'users', userId, collectionName, docId);
}

function parseOutboxPayload(item: SyncOutboxItem, deviceId: string): Record<string, unknown> {
  const now = item.clientUpdatedAt || new Date().toISOString();
  let parsed: Record<string, unknown> = {};
  if (item.payloadJson) {
    try {
      parsed = JSON.parse(item.payloadJson) as Record<string, unknown>;
    } catch (err) {
      console.warn('[FirestoreSync] Corrupt outbox payloadJson:', item.opId, err);
      parsed = {};
    }
  }

  const sanitized = stripUndefinedFields(parsed);
  if ('lastSyncedRev' in sanitized) {
    delete sanitized.lastSyncedRev;
  }
  const rev = typeof sanitized.revision === 'number' ? sanitized.revision : item.revision;
  const isDelete = item.operation === 'delete';
  return {
    ...sanitized,
    ownerUid: item.ownerUid,
    deviceId: typeof sanitized.deviceId === 'string' && sanitized.deviceId ? sanitized.deviceId : deviceId,
    revision: rev,
    ...(item.collection === 'attendanceRecords'
      ? { syncStatus: 'synced', baseRevision: rev }
      : {}),
    updatedAt: typeof sanitized.updatedAt === 'string' ? sanitized.updatedAt : now,
    deletedAt: isDelete
      ? typeof sanitized.deletedAt === 'string'
        ? sanitized.deletedAt
        : now
      : deleteField(),
    cloudSyncedAt: serverTimestamp(),
  };
}

class TransactionConflictError extends Error {
  constructor(public readonly remoteRecord: AttendanceRecord) {
    super('Firestore revision mismatch detected inside transaction.');
    this.name = 'TransactionConflictError';
  }
}

async function commitAttendanceWithTransaction(params: {
  db: Firestore;
  userId: string;
  recordKey: string;
  payload: Record<string, unknown>;
  expectedLastSyncedRev: number;
  localDeviceId: string;
  forceOverwrite?: boolean;
}): Promise<number> {
  const ref = resolveDocRef(params.db, params.userId, 'attendanceRecords', params.recordKey);
  const { lastSyncedRev: _localOnly, ...wirePayload } = params.payload;
  const localRev = typeof wirePayload.revision === 'number' ? wirePayload.revision : 1;
  let effectiveRev = localRev;

  await runTransaction(params.db, async (txn) => {
    const snap = await txn.get(ref);
    effectiveRev = localRev;
    if (snap.exists() && !params.forceOverwrite) {
      const cloud = snap.data() as AttendanceRecord;
      const cloudRev = typeof cloud.revision === 'number' ? cloud.revision : 1;
      const sameDevice = Boolean(cloud.deviceId && cloud.deviceId === params.localDeviceId);
      const bothSoftDeleted = Boolean(cloud.deletedAt) && Boolean(wirePayload.deletedAt);
      const cloudChangedSinceSync = cloudRev > params.expectedLastSyncedRev;
      const localChangedSinceSync = localRev > params.expectedLastSyncedRev;

      if (bothSoftDeleted) {
        effectiveRev = Math.max(localRev, cloudRev);
      } else if (cloudChangedSinceSync && localChangedSinceSync && !sameDevice) {
        const outcomeDiffers =
          cloud.status !== wirePayload.status ||
          Boolean(cloud.deletedAt) !== Boolean(wirePayload.deletedAt);
        if (outcomeDiffers) {
          throw new TransactionConflictError({ ...cloud, revision: cloudRev });
        }
        effectiveRev = Math.max(localRev, cloudRev);
      } else if (sameDevice && cloudRev >= localRev) {
        effectiveRev =
          cloudRev === localRev &&
          cloud.status === wirePayload.status &&
          Boolean(cloud.deletedAt) === Boolean(wirePayload.deletedAt)
            ? cloudRev
            : cloudRev + 1;
      }
    }
    if (snap.exists() && params.forceOverwrite) {
      const cloud = snap.data() as AttendanceRecord;
      const cloudRev = typeof cloud.revision === 'number' ? cloud.revision : 1;
      effectiveRev = Math.max(localRev, cloudRev + 1);
    }

    txn.set(
      ref,
      {
        ...wirePayload,
        ownerUid: params.userId,
        revision: effectiveRev,
        baseRevision: effectiveRev,
        syncStatus: 'synced',
        cloudSyncedAt: serverTimestamp(),
      },
      { merge: true },
    );
  });

  lastLocalCloudWriteAtMs = Date.now();
  return effectiveRev;
}

function assertAuthenticatedOwner(userId: string): void {
  const auth = getFirebaseAuth();
  if (!auth?.currentUser || auth.currentUser.uid !== userId) {
    throw new SyncAuthRequiredError('Please sign in again before syncing with Firestore.');
  }
}

export async function flushOutboxToFirestore(
  userId: string,
  options: { includeExhausted?: boolean } = {},
): Promise<number> {
  assertAuthenticatedOwner(userId);
  const db = getFirebaseFirestore();
  if (!db) {
    throw new Error('Firebase Firestore is not configured.');
  }

  const nowISO = new Date().toISOString();
  const readyItems = await loadReadyOutboxItems(userId, nowISO);
  const items = options.includeExhausted
    ? readyItems
    : readyItems.filter((item) => item.attempts < MAX_OUTBOX_AUTO_ATTEMPTS);

  if (items.length === 0) return 0;

  const deviceId = await getInstallDeviceId();
  let pushed = 0;

  const attItems = items.filter((item) => item.collection === 'attendanceRecords');
  const batchItems = items.filter((item) => item.collection !== 'attendanceRecords');

  for (let i = 0; i < batchItems.length; i += BATCH_LIMIT) {
    const chunk = batchItems.slice(i, i + BATCH_LIMIT);
    const opIds = chunk.map((item) => item.opId);
    const refs: OutboxCommitRef[] = chunk.map((item) => ({
      opId: item.opId,
      clientUpdatedAt: item.clientUpdatedAt,
      revision: item.revision,
      collection: item.collection,
      docId: item.docId,
    }));

    await markOutboxItemsInFlight(userId, opIds);
    const batch = writeBatch(db);

    for (const item of chunk) {
      const ref = resolveDocRef(db, userId, item.collection, item.docId);
      const data = parseOutboxPayload(item, deviceId);
      batch.set(ref, data, { merge: true });
    }

    try {
      await batch.commit();
      lastLocalCloudWriteAtMs = Date.now();
      await markOutboxItemsCompleted(userId, refs);
      pushed += chunk.length;
    } catch (err) {
      const classified = classifyFirestoreSyncError(err);
      const maxAttemptsSeen = chunk.reduce((m, item) => Math.max(m, item.attempts), 0);
      const backoffMs = computeBackoffDelayMs(maxAttemptsSeen + 1);
      const nextRetryAt =
        classified.kind === 'permanent'
          ? null
          : new Date(Date.now() + backoffMs).toISOString();

      await recordOutboxRetryFailure(userId, refs, {
        errorMessage: classified.message,
        permanent: classified.kind === 'permanent',
        nextRetryAt,
      });

      if (classified.kind === 'auth') {
        throw new SyncAuthRequiredError(classified.message);
      }
      throw new Error(classified.message);
    }
  }

  for (const item of attItems) {
    const ref: OutboxCommitRef = {
      opId: item.opId,
      clientUpdatedAt: item.clientUpdatedAt,
      revision: item.revision,
      collection: item.collection,
      docId: item.docId,
    };
    await markOutboxItemsInFlight(userId, [item.opId]);

    let parsedLocal: Partial<AttendanceRecord> = {};
    if (item.payloadJson) {
      try {
        parsedLocal = JSON.parse(item.payloadJson) as Partial<AttendanceRecord>;
      } catch (err) {
        console.warn('[FirestoreSync] Corrupt local outbox payloadJson:', item.opId, err);
        parsedLocal = {};
      }
    }
    const expectedLastSyncedRev =
      typeof parsedLocal.lastSyncedRev === 'number'
        ? parsedLocal.lastSyncedRev
        : typeof parsedLocal.baseRevision === 'number'
          ? parsedLocal.baseRevision
          : 0;
    const payload = parseOutboxPayload(item, deviceId);

    try {
      await enqueueSlotWrite(item.docId, () =>
        commitAttendanceWithTransaction({
          db,
          userId,
          recordKey: item.docId,
          payload,
          expectedLastSyncedRev,
          localDeviceId: deviceId,
        }),
      );
      await markOutboxItemsCompleted(userId, [ref]);
      pushed += 1;
    } catch (err) {
      if (err instanceof TransactionConflictError) {
        const localRec = {
          ...(parsedLocal as AttendanceRecord),
          revision: item.revision,
          lastSyncedRev: expectedLastSyncedRev,
        };
        const conflict: RecordConflictItem = {
          recordKey: item.docId,
          date: localRec.date || err.remoteRecord.date,
          slotId: localRec.slotId || err.remoteRecord.slotId,
          subjectId: localRec.subjectId || err.remoteRecord.subjectId,
          semesterId: localRec.semesterId || err.remoteRecord.semesterId,
          subjectCode: localRec.subjectCode ?? err.remoteRecord.subjectCode,
          subjectName: localRec.subjectName ?? err.remoteRecord.subjectName,
          localRecord: localRec,
          remoteRecord: err.remoteRecord,
          detectedAt: new Date().toISOString(),
        };
        if (isTrueDivergentConflict(conflict)) {
          const existing = await loadUnresolvedConflicts(userId);
          await saveUnresolvedConflicts(userId, [
            ...existing.filter((c) => c.recordKey !== conflict.recordKey),
            conflict,
          ]);
        }
        await markOutboxItemsCompleted(userId, [ref]);
        continue;
      }

      const classified = classifyFirestoreSyncError(err);
      const backoffMs = computeBackoffDelayMs(item.attempts + 1);
      const nextRetryAt =
        classified.kind === 'permanent'
          ? null
          : new Date(Date.now() + backoffMs).toISOString();

      await recordOutboxRetryFailure(userId, [ref], {
        errorMessage: classified.message,
        permanent: classified.kind === 'permanent',
        nextRetryAt,
      });

      if (classified.kind === 'auth') {
        throw new SyncAuthRequiredError(classified.message);
      }
      throw new Error(classified.message);
    }
  }

  return pushed;
}

function extractDocs<T>(docs: readonly { data: () => DocumentData }[]): T[] {
  return docs.map((d) => {
    const raw = d.data() as Record<string, unknown>;
    if (raw.deletedAt === null) {
      const { deletedAt: _ignored, ...rest } = raw;
      return rest as T;
    }
    return raw as T;
  });
}

function mergeDeltaList<T extends { id: string }>(
  existing: readonly T[],
  deltas: readonly T[],
  getKey: (item: T) => string,
): T[] {
  if (deltas.length === 0) return [...existing];
  const map = new Map<string, T>();
  for (const item of existing) map.set(getKey(item), item);
  for (const delta of deltas) map.set(getKey(delta), delta);
  return Array.from(map.values());
}

async function fetchRemoteSnapshot(
  db: Firestore,
  userId: string,
  localBaseline: AppPersistedState,
  lastSyncedAt: string | null,
): Promise<RemoteCloudSnapshot> {
  const fetchCollection = async <T>(name: SyncCollectionName): Promise<T[]> => {
    const colRef = collection(db, 'users', userId, name);
    if (!lastSyncedAt) {
      const snap = await getDocs(colRef);
      return extractDocs<T>(snap.docs);
    }
    const deltaQ = query(colRef, where('updatedAt', '>', lastSyncedAt));
    const snap = await getDocs(deltaQ);
    return extractDocs<T>(snap.docs);
  };

  const [
    profileSnap,
    settingsSnap,
    semestersDelta,
    subjectsDelta,
    slotsDelta,
    attendanceDelta,
    holidaysDelta,
    exceptionsDelta,
  ] = await Promise.all([
    getDoc(doc(db, 'users', userId, 'meta', 'profile')),
    getDoc(doc(db, 'users', userId, 'meta', 'settings')),
    fetchCollection<Semester>('semesters'),
    fetchCollection<Subject>('subjects'),
    fetchCollection<TimetableSlot>('timetableSlots'),
    fetchCollection<AttendanceRecord>('attendanceRecords'),
    fetchCollection<AcademicHoliday>('holidays'),
    fetchCollection<TimetableException>('exceptions'),
  ]);

  if (!lastSyncedAt) {
    return {
      profile: profileSnap.exists() ? (profileSnap.data() as StudentProfile) : null,
      settings: settingsSnap.exists() ? (settingsSnap.data() as AppSettings) : null,
      semesters: semestersDelta,
      subjects: subjectsDelta,
      slots: slotsDelta,
      attendanceRecords: attendanceDelta,
      holidays: holidaysDelta,
      exceptions: exceptionsDelta,
    };
  }

  return {
    profile: profileSnap.exists() ? (profileSnap.data() as StudentProfile) : localBaseline.profile,
    settings: settingsSnap.exists() ? (settingsSnap.data() as AppSettings) : localBaseline.settings,
    semesters: mergeDeltaList(localBaseline.semesters, semestersDelta, (s) => s.id),
    subjects: mergeDeltaList(localBaseline.subjects, subjectsDelta, (s) => s.id),
    slots: mergeDeltaList(localBaseline.slots, slotsDelta, (s) => s.id),
    attendanceRecords: mergeDeltaList(
      localBaseline.attendanceRecords,
      attendanceDelta,
      (r) => getAttendanceDedupKey(r.date, r.slotId),
    ),
    holidays: mergeDeltaList(localBaseline.holidays, holidaysDelta, (h) => h.id),
    exceptions: mergeDeltaList(localBaseline.exceptions, exceptionsDelta, (e) => e.id),
  };
}

interface PendingPushItem {
  collection: SyncCollectionName;
  docId: string;
  payload: Record<string, unknown>;
}

async function pushDirtyReconciledItems(
  db: Firestore,
  userId: string,
  items: readonly PendingPushItem[],
  deviceId: string,
): Promise<{ pushedCount: number; transactionConflicts: RecordConflictItem[] }> {
  if (items.length === 0) return { pushedCount: 0, transactionConflicts: [] };

  let total = 0;
  const transactionConflicts: RecordConflictItem[] = [];
  const attItems = items.filter((item) => item.collection === 'attendanceRecords');
  const batchItems = items.filter((item) => item.collection !== 'attendanceRecords');

  for (let i = 0; i < batchItems.length; i += BATCH_LIMIT) {
    const chunk = batchItems.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const ref = resolveDocRef(db, userId, item.collection, item.docId);
      const sanitized = stripUndefinedFields(item.payload);
      batch.set(
        ref,
        {
          ...sanitized,
          ownerUid: userId,
          deviceId:
            typeof sanitized.deviceId === 'string' && sanitized.deviceId
              ? sanitized.deviceId
              : deviceId,
          revision:
            typeof sanitized.revision === 'number' && sanitized.revision >= 1
              ? sanitized.revision
              : 1,
          deletedAt:
            typeof sanitized.deletedAt === 'string'
              ? sanitized.deletedAt
              : deleteField(),
          cloudSyncedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }
    await batch.commit();
    lastLocalCloudWriteAtMs = Date.now();
    total += chunk.length;
  }

  for (const item of attItems) {
    const sanitized = stripUndefinedFields(item.payload);
    const rev = typeof sanitized.revision === 'number' ? sanitized.revision : 1;
    const expectedLastSyncedRev =
      typeof sanitized.lastSyncedRev === 'number'
        ? sanitized.lastSyncedRev
        : typeof sanitized.baseRevision === 'number'
          ? sanitized.baseRevision
          : 0;
    const payload: Record<string, unknown> = {
      ...sanitized,
      ownerUid: userId,
      deviceId:
        typeof sanitized.deviceId === 'string' && sanitized.deviceId
          ? sanitized.deviceId
          : deviceId,
      revision: rev,
      baseRevision: rev,
      syncStatus: 'synced',
      deletedAt:
        typeof sanitized.deletedAt === 'string'
          ? sanitized.deletedAt
          : deleteField(),
    };

    try {
      await enqueueSlotWrite(item.docId, () =>
        commitAttendanceWithTransaction({
          db,
          userId,
          recordKey: item.docId,
          payload,
          expectedLastSyncedRev,
          localDeviceId: deviceId,
        }),
      );
      total += 1;
    } catch (err) {
      if (err instanceof TransactionConflictError) {
        const localRec = item.payload as unknown as AttendanceRecord;
        const conflict: RecordConflictItem = {
          recordKey: item.docId,
          date: localRec.date || err.remoteRecord.date,
          slotId: localRec.slotId || err.remoteRecord.slotId,
          subjectId: localRec.subjectId || err.remoteRecord.subjectId,
          semesterId: localRec.semesterId || err.remoteRecord.semesterId,
          subjectCode: localRec.subjectCode ?? err.remoteRecord.subjectCode,
          subjectName: localRec.subjectName ?? err.remoteRecord.subjectName,
          localRecord: localRec,
          remoteRecord: err.remoteRecord,
          detectedAt: new Date().toISOString(),
        };
        if (isTrueDivergentConflict(conflict)) {
          transactionConflicts.push(conflict);
        }
        continue;
      }
      throw err;
    }
  }

  return { pushedCount: total, transactionConflicts };
}

async function runFullSyncInternal(
  userId: string,
  options: { forceFullPull?: boolean; includeExhausted?: boolean } = {},
): Promise<SyncRunResult> {
  assertAuthenticatedOwner(userId);
  const db = getFirebaseFirestore();
  if (!db) {
    throw new Error('Firebase Firestore is not configured.');
  }

  const pushedOutbox = await flushOutboxToFirestore(userId, {
    includeExhausted: options.includeExhausted,
  });

  const [local, pendingOutbox, tombstones, watermarks, lastSyncedAt, deviceId, existingConflicts] =
    await Promise.all([
      loadLocalState(userId),
      loadOutboxItems(userId),
      loadLocalTombstones(userId),
      loadAttendanceWatermarks(userId),
      options.forceFullPull ? Promise.resolve(null) : getLastSyncTimestamp(userId),
      getInstallDeviceId(),
      loadUnresolvedConflicts(userId),
    ]);

  let remote: RemoteCloudSnapshot;
  try {
    remote = await fetchRemoteSnapshot(db, userId, local, lastSyncedAt);
  } catch (err) {
    const classified = classifyFirestoreSyncError(err);
    if (classified.kind === 'auth') {
      throw new SyncAuthRequiredError(classified.message);
    }
    throw new Error(classified.message);
  }

  const reconciled = reconcileStateSnapshots({
    local,
    remote,
    pendingOutbox,
    localTombstones: tombstones,
    localWatermarks: watermarks,
    localDeviceId: deviceId,
  });

  const dirtyItems: PendingPushItem[] = [];
  if (reconciled.dirtyCollections.profile && reconciled.mergedState.profile) {
    dirtyItems.push({
      collection: 'profile',
      docId: 'profile',
      payload: reconciled.mergedState.profile as unknown as Record<string, unknown>,
    });
  }
  if (reconciled.dirtyCollections.settings) {
    dirtyItems.push({
      collection: 'settings',
      docId: 'settings',
      payload: reconciled.mergedState.settings as unknown as Record<string, unknown>,
    });
  }
  for (const s of reconciled.dirtyCollections.semesters) {
    dirtyItems.push({
      collection: 'semesters',
      docId: s.id,
      payload: s as unknown as Record<string, unknown>,
    });
  }
  for (const s of reconciled.dirtyCollections.subjects) {
    dirtyItems.push({
      collection: 'subjects',
      docId: s.id,
      payload: s as unknown as Record<string, unknown>,
    });
  }
  for (const slot of reconciled.dirtyCollections.slots) {
    dirtyItems.push({
      collection: 'timetableSlots',
      docId: slot.id,
      payload: slot as unknown as Record<string, unknown>,
    });
  }
  for (const rec of reconciled.dirtyCollections.attendanceRecords) {
    dirtyItems.push({
      collection: 'attendanceRecords',
      docId: getAttendanceDedupKey(rec.date, rec.slotId),
      payload: rec as unknown as Record<string, unknown>,
    });
  }
  for (const hol of reconciled.dirtyCollections.holidays) {
    dirtyItems.push({
      collection: 'holidays',
      docId: hol.id,
      payload: hol as unknown as Record<string, unknown>,
    });
  }
  for (const ex of reconciled.dirtyCollections.exceptions) {
    dirtyItems.push({
      collection: 'exceptions',
      docId: ex.id,
      payload: ex as unknown as Record<string, unknown>,
    });
  }

  let pushedDirty = 0;
  let txnConflicts: RecordConflictItem[] = [];
  try {
    const pushRes = await pushDirtyReconciledItems(db, userId, dirtyItems, deviceId);
    pushedDirty = pushRes.pushedCount;
    txnConflicts = pushRes.transactionConflicts;
  } catch (err) {
    const classified = classifyFirestoreSyncError(err);
    if (classified.kind === 'auth') {
      throw new SyncAuthRequiredError(classified.message);
    }
    throw new Error(classified.message);
  }

  const conflictedTxnKeys = new Set(txnConflicts.map((c) => c.recordKey));

  // Mark successfully pushed attendance records as synced in local state so
  // subsequent syncs do not treat them as unpushed pending edits.
  const pushedAttKeys = new Map<string, number>();
  for (const rec of reconciled.dirtyCollections.attendanceRecords) {
    const k = getAttendanceDedupKey(rec.date, rec.slotId);
    if (!rec.deletedAt && !conflictedTxnKeys.has(k)) {
      pushedAttKeys.set(k, rec.revision ?? 1);
    }
  }

  // Re-read latest local state to avoid overwriting any edits tapped while network I/O ran.
  const latestLocal = await loadLocalState(userId);
  const preSyncMap = new Map(
    local.attendanceRecords.map((r) => [getAttendanceDedupKey(r.date, r.slotId), r]),
  );
  const latestChangedMap = new Map<string, AttendanceRecord>();
  for (const r of latestLocal.attendanceRecords) {
    const k = getAttendanceDedupKey(r.date, r.slotId);
    const prev = preSyncMap.get(k);
    if (!prev || r.updatedAt !== prev.updatedAt || (r.revision ?? 1) !== (prev.revision ?? 1)) {
      latestChangedMap.set(k, r);
    }
  }

  const finalAttendanceRecords = reconciled.mergedState.attendanceRecords.map((rec) => {
    const k = getAttendanceDedupKey(rec.date, rec.slotId);
    const concurrentLocal = latestChangedMap.get(k);
    if (concurrentLocal) {
      latestChangedMap.delete(k);
      return concurrentLocal;
    }
    if (conflictedTxnKeys.has(k)) {
      return {
        ...rec,
        syncStatus: 'conflict' as const,
      };
    }
    const pushedRev = pushedAttKeys.get(k);
    if (pushedRev !== undefined && (rec.revision ?? 1) === pushedRev && rec.syncStatus !== 'conflict') {
      return {
        ...rec,
        syncStatus: 'synced' as const,
        baseRevision: pushedRev,
        lastSyncedRev: pushedRev,
      };
    }
    return rec;
  });
  for (const extraConcurrent of latestChangedMap.values()) {
    finalAttendanceRecords.push(extraConcurrent);
  }

  const finalMergedState: AppPersistedState = {
    ...reconciled.mergedState,
    attendanceRecords: finalAttendanceRecords,
  };

  const tombstoneMapForStorage: Record<string, Record<string, string>> = {};
  for (const [col, ids] of Object.entries(reconciled.deletedIds)) {
    if (ids.length > 0) {
      const existingCol = tombstones[col as keyof typeof tombstones] ?? {};
      const now = new Date().toISOString();
      tombstoneMapForStorage[col] = Object.fromEntries(
        ids.map((id) => [id, existingCol[id] ?? now]),
      );
    }
  }

  // Only retain conflicts where BOTH local and cloud actually changed since lastSyncedRev.
  const conflictMap = new Map<string, RecordConflictItem>();
  for (const c of existingConflicts) {
    if (isTrueDivergentConflict(c)) {
      conflictMap.set(c.recordKey, c);
    }
  }
  for (const c of reconciled.unresolvedConflicts) {
    if (isTrueDivergentConflict(c)) {
      conflictMap.set(c.recordKey, c);
    }
  }
  for (const c of txnConflicts) {
    if (isTrueDivergentConflict(c)) {
      conflictMap.set(c.recordKey, c);
    }
  }
  const mergedConflicts = Array.from(conflictMap.values());

  await replaceMergedLocalState(userId, finalMergedState, tombstoneMapForStorage);
  await saveUnresolvedConflicts(userId, mergedConflicts);

  const syncedAt = new Date().toISOString();
  await setLastSyncTimestamp(userId, syncedAt);

  return {
    mergedState: finalMergedState,
    conflictsResolved: reconciled.conflictsResolved,
    unresolvedConflicts: mergedConflicts,
    pushedCount: pushedOutbox + pushedDirty,
    syncedAt,
  };
}

/**
 * Writes a user-resolved attendance record to Firestore using a transaction with
 * serverTimestamp() and performs read-back verification before clearing the conflict.
 */
export async function syncResolvedConflictRecord(
  userId: string,
  resolved: AttendanceRecord,
): Promise<AttendanceRecord> {
  assertAuthenticatedOwner(userId);
  const db = getFirebaseFirestore();
  if (!db) {
    throw new Error('Firebase Firestore is not configured.');
  }

  if (activeSyncPromise) {
    await activeSyncPromise.catch(() => {});
  }

  const recordKey = getAttendanceDedupKey(resolved.date, resolved.slotId);
  const ref = resolveDocRef(db, userId, 'attendanceRecords', recordKey);
  const sanitized = stripUndefinedFields(resolved);
  const rev = resolved.revision ?? 1;

  const cloudPayload: Record<string, unknown> = {
    ...sanitized,
    ownerUid: userId,
    revision: rev,
    baseRevision: rev,
    syncStatus: 'synced',
    deletedAt: resolved.deletedAt ?? null,
  };

  try {
    const effectiveRev = await enqueueSlotWrite(recordKey, () =>
      commitAttendanceWithTransaction({
        db,
        userId,
        recordKey,
        payload: cloudPayload,
        expectedLastSyncedRev: resolved.lastSyncedRev ?? resolved.baseRevision ?? 0,
        localDeviceId: resolved.deviceId ?? '',
        forceOverwrite: true,
      }),
    );

    const verifiedSnap = await getDoc(ref);
    if (!verifiedSnap.exists()) {
      throw new Error('Cloud document verification failed: record not found after write.');
    }
    const verifiedData = verifiedSnap.data() as Record<string, unknown>;
    if (
      verifiedData.ownerUid !== userId ||
      verifiedData.status !== resolved.status ||
      verifiedData.revision !== effectiveRev ||
      verifiedData.updatedAt !== resolved.updatedAt ||
      Boolean(verifiedData.deletedAt) !== Boolean(resolved.deletedAt)
    ) {
      throw new Error('Cloud verification mismatch: remote record does not match resolved version.');
    }

    await clearOutboxDocIfSuperseded(userId, 'attendanceRecords', recordKey, effectiveRev);

    return {
      ...resolved,
      revision: effectiveRev,
      baseRevision: effectiveRev,
      lastSyncedRev: effectiveRev,
      syncStatus: 'synced',
    };
  } catch (err) {
    const classified = classifyFirestoreSyncError(err);
    if (classified.kind === 'auth') {
      throw new SyncAuthRequiredError(classified.message);
    }
    throw new Error(classified.message);
  }
}

export async function syncWithFirestore(
  userId: string,
  options: { forceFullPull?: boolean; includeExhausted?: boolean } = {},
): Promise<SyncRunResult> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }
  activeSyncPromise = runFullSyncInternal(userId, options).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

/**
 * Listens for remote Cloud Firestore updates on the authenticated user's path
 * and ignores immediate local-echo bursts to prevent redundant Spark read usage.
 */
export function subscribeToUserCloudUpdates(
  userId: string,
  onRemoteSignal: () => void,
): Unsubscribe {
  const db = getFirebaseFirestore();
  if (!db) return () => {};

  let timer: ReturnType<typeof setTimeout> | null = null;
  const settledCollections = new Set<string>();

  const makeHandler =
    (collectionKey: string) =>
    (snapshot: { metadata?: { hasPendingWrites?: boolean } }) => {
      if (!settledCollections.has(collectionKey)) {
        settledCollections.add(collectionKey);
        return;
      }
      if (snapshot.metadata?.hasPendingWrites) return;
      if (Date.now() - lastLocalCloudWriteAtMs < 1500) return;

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        onRemoteSignal();
      }, 600);
    };

  const unsubs: Unsubscribe[] = [
    onSnapshot(collection(db, 'users', userId, 'meta'), makeHandler('meta'), () => {}),
    onSnapshot(collection(db, 'users', userId, 'semesters'), makeHandler('semesters'), () => {}),
    onSnapshot(collection(db, 'users', userId, 'subjects'), makeHandler('subjects'), () => {}),
    onSnapshot(collection(db, 'users', userId, 'timetableSlots'), makeHandler('timetableSlots'), () => {}),
    onSnapshot(collection(db, 'users', userId, 'attendanceRecords'), makeHandler('attendanceRecords'), () => {}),
    onSnapshot(collection(db, 'users', userId, 'holidays'), makeHandler('holidays'), () => {}),
    onSnapshot(collection(db, 'users', userId, 'exceptions'), makeHandler('exceptions'), () => {}),
  ];

  return () => {
    if (timer) clearTimeout(timer);
    for (const unsub of unsubs) {
      unsub();
    }
  };
}
