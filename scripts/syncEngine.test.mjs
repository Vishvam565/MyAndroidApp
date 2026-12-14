import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  classifyFirestoreSyncError,
  computeBackoffDelayMs,
  deduplicateAttendanceRecords,
  getAttendanceDedupKey,
  getDeterministicAttendanceId,
  isTrueDivergentConflict,
  reconcileStateSnapshots,
  resolveConflictChoice,
} from '../src/services/syncEngine.ts';

function makeBaseState(overrides = {}) {
  return {
    version: 1,
    profile: null,
    semesters: [],
    subjects: [],
    slots: [],
    attendanceRecords: [],
    holidays: [],
    exceptions: [],
    settings: {
      theme: 'system',
      splitTheoryPractical: true,
      lowAttendanceAlerts: true,
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    ...overrides,
  };
}

function makeAttendance(overrides = {}) {
  return {
    id: 'att-1',
    semesterId: 'sem-1',
    subjectId: 'sub-1',
    slotId: 'slot-1',
    date: '2026-12-10',
    status: 'PRESENT',
    markedAt: '2026-12-10T09:05:00.000Z',
    updatedAt: '2026-12-10T09:05:00.000Z',
    editCount: 0,
    revision: 1,
    baseRevision: 0,
    deviceId: 'dev-a',
    syncStatus: 'pending',
    ...overrides,
  };
}

describe('syncEngine duplicate prevention, conflict resolution, and backoff', () => {
  it('deduplicates records sharing (date, slotId) by higher revision then timestamp', () => {
    const rev1 = makeAttendance({
      id: 'att-old',
      status: 'ABSENT',
      revision: 1,
      updatedAt: '2026-12-10T09:05:00.000Z',
    });
    const rev2 = makeAttendance({
      id: 'att-new',
      status: 'PRESENT',
      revision: 2,
      updatedAt: '2026-12-10T09:10:00.000Z',
    });

    const deduped = deduplicateAttendanceRecords([rev1, rev2]);
    assert.equal(deduped.length, 1);
    assert.equal(deduped[0]?.id, 'att-new');
    assert.equal(deduped[0]?.status, 'PRESENT');
  });

  it('preserves existing local attendance records and queues them for upload on first cloud sync', () => {
    const existingRecord = makeAttendance({
      id: 'att-local-only',
      date: '2026-12-09',
      slotId: 'slot-cs301',
      status: 'PRESENT',
    });

    const result = reconcileStateSnapshots({
      local: makeBaseState({
        attendanceRecords: [existingRecord],
      }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [],
      localDeviceId: 'dev-a',
    });

    assert.equal(result.mergedState.attendanceRecords.length, 1);
    assert.equal(result.mergedState.attendanceRecords[0]?.id, 'att-local-only');
    assert.equal(result.dirtyCollections.attendanceRecords.length, 1);
    assert.equal(result.unresolvedConflicts.length, 0);
  });

  it('flags true concurrent multi-device divergence as an unresolved conflict instead of silently discarding', () => {
    const dedupKey = getAttendanceDedupKey('2026-12-11', 'slot-1');
    const localRec = makeAttendance({
      id: 'att-local',
      date: '2026-12-11',
      slotId: 'slot-1',
      status: 'PRESENT',
      revision: 2,
      baseRevision: 1,
      deviceId: 'dev-a',
      updatedAt: '2026-12-11T10:15:00.000Z',
    });
    const remoteRec = makeAttendance({
      id: 'att-remote',
      date: '2026-12-11',
      slotId: 'slot-1',
      status: 'ABSENT',
      revision: 2,
      baseRevision: 1,
      deviceId: 'dev-b',
      updatedAt: '2026-12-11T10:05:00.000Z',
    });

    const result = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [localRec] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [remoteRec],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [
        {
          opId: `user-1:attendanceRecords:${dedupKey}`,
          ownerUid: 'user-1',
          collection: 'attendanceRecords',
          docId: dedupKey,
          operation: 'upsert',
          payloadJson: JSON.stringify(localRec),
          clientUpdatedAt: localRec.updatedAt,
          revision: 2,
          status: 'pending',
          attempts: 0,
          createdAt: localRec.updatedAt,
        },
      ],
      localDeviceId: 'dev-a',
    });

    assert.equal(result.unresolvedConflicts.length, 1);
    assert.equal(result.unresolvedConflicts[0]?.localRecord.status, 'PRESENT');
    assert.equal(result.unresolvedConflicts[0]?.remoteRecord.status, 'ABSENT');
    assert.equal(result.mergedState.attendanceRecords.length, 1);
    assert.equal(result.mergedState.attendanceRecords[0]?.syncStatus, 'conflict');

    const resolved = resolveConflictChoice({
      conflict: result.unresolvedConflicts[0],
      choice: 'remote',
      deviceId: 'dev-a',
      nowISO: '2026-12-11T11:00:00.000Z',
    });
    assert.equal(resolved.status, 'ABSENT');
    assert.equal(resolved.revision, 3);
    assert.equal(resolved.syncStatus, 'pending');
  });

  it('respects tombstones so deleted slots are not resurrected by older cloud snapshots', () => {
    const staleCloudSlot = {
      id: 'slot-deleted',
      semesterId: 'sem-1',
      subjectId: 'sub-1',
      dayOfWeek: 2,
      startTime: '11:00',
      endTime: '12:00',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };

    const result = reconcileStateSnapshots({
      local: makeBaseState({ slots: [] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [staleCloudSlot],
        attendanceRecords: [],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [],
      localTombstones: {
        timetableSlots: {
          'slot-deleted': '2026-12-12T08:00:00.000Z',
        },
      },
    });

    assert.equal(result.mergedState.slots.length, 0);
    assert.deepEqual(result.deletedIds.timetableSlots, ['slot-deleted']);
  });

  it('classifies transient, auth, and permanent sync errors and computes exponential backoff', () => {
    assert.equal(classifyFirestoreSyncError({ code: 'permission-denied' }).kind, 'permanent');
    assert.equal(classifyFirestoreSyncError({ code: 'invalid-argument' }).kind, 'permanent');
    assert.equal(classifyFirestoreSyncError({ code: 'unauthenticated' }).kind, 'auth');
    assert.equal(classifyFirestoreSyncError({ code: 'unavailable' }).kind, 'transient');

    assert.equal(computeBackoffDelayMs(1), 15_000);
    assert.equal(computeBackoffDelayMs(2), 30_000);
    assert.equal(computeBackoffDelayMs(3), 60_000);
    assert.equal(computeBackoffDelayMs(20), 15 * 60 * 1000);
  });

  it('does NOT flag a false multi-device conflict on rapid edits from the same deviceId even with stale baseRevision', () => {
    const dedupKey = getAttendanceDedupKey('2026-12-13', 'slot-work');
    const localRec = makeAttendance({
      id: 'att-6',
      date: '2026-12-13',
      slotId: 'slot-work',
      status: 'PRESENT',
      revision: 6,
      baseRevision: 4,
      editCount: 5,
      deviceId: 'dev-same',
      syncStatus: 'pending',
      updatedAt: '2026-12-13T08:15:07.249Z',
    });
    const staleCloudRec = makeAttendance({
      id: 'att-5',
      date: '2026-12-13',
      slotId: 'slot-work',
      status: 'ABSENT',
      revision: 5,
      baseRevision: 4,
      editCount: 4,
      deviceId: 'dev-same',
      syncStatus: 'synced',
      updatedAt: '2026-12-13T08:14:40.000Z',
    });

    const result = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [localRec] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [staleCloudRec],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [
        {
          opId: `user-1:attendanceRecords:${dedupKey}`,
          ownerUid: 'user-1',
          collection: 'attendanceRecords',
          docId: dedupKey,
          operation: 'upsert',
          payloadJson: JSON.stringify(localRec),
          clientUpdatedAt: localRec.updatedAt,
          revision: 6,
          status: 'pending',
          attempts: 0,
          createdAt: localRec.updatedAt,
        },
      ],
      localDeviceId: 'dev-same',
    });

    assert.equal(result.unresolvedConflicts.length, 0);
    assert.equal(result.mergedState.attendanceRecords.length, 1);
    assert.equal(result.mergedState.attendanceRecords[0]?.status, 'PRESENT');
    assert.equal(result.dirtyCollections.attendanceRecords.length, 1);
  });

  it('fast-forwards when cloud record is strictly newer and local has no pending edits', () => {
    const localRec = makeAttendance({
      id: 'att-1',
      status: 'ABSENT',
      revision: 1,
      baseRevision: 1,
      syncStatus: 'synced',
      deviceId: 'dev-a',
      updatedAt: '2026-12-10T09:05:00.000Z',
    });
    const cloudRec = makeAttendance({
      id: 'att-1',
      status: 'PRESENT',
      revision: 2,
      baseRevision: 1,
      syncStatus: 'synced',
      deviceId: 'dev-b',
      updatedAt: '2026-12-10T10:00:00.000Z',
    });

    const result = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [localRec] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [cloudRec],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [],
      localDeviceId: 'dev-a',
    });

    assert.equal(result.unresolvedConflicts.length, 0);
    assert.equal(result.mergedState.attendanceRecords[0]?.status, 'PRESENT');
    assert.equal(result.mergedState.attendanceRecords[0]?.baseRevision, 2);
    assert.equal(result.mergedState.attendanceRecords[0]?.syncStatus, 'synced');
  });

  it('auto-converges when two devices independently mark the exact same status', () => {
    const localRec = makeAttendance({
      status: 'PRESENT',
      revision: 2,
      baseRevision: 1,
      deviceId: 'dev-a',
      syncStatus: 'pending',
      updatedAt: '2026-12-11T10:05:00.000Z',
    });
    const remoteRec = makeAttendance({
      status: 'PRESENT',
      revision: 2,
      baseRevision: 1,
      deviceId: 'dev-b',
      syncStatus: 'synced',
      updatedAt: '2026-12-11T10:06:00.000Z',
    });

    const result = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [localRec] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [remoteRec],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [],
      localDeviceId: 'dev-a',
    });

    assert.equal(result.unresolvedConflicts.length, 0);
    assert.equal(result.conflictsResolved, 1);
    assert.equal(result.mergedState.attendanceRecords[0]?.syncStatus, 'synced');
  });

  it('handles soft-delete conflict vs remote edit and preserves deletedAt when chosen', () => {
    const dedupKey = getAttendanceDedupKey('2026-12-12', 'slot-lab');
    const localDeletedPayload = makeAttendance({
      id: dedupKey,
      date: '2026-12-12',
      slotId: 'slot-lab',
      status: 'NOT_MARKED',
      revision: 2,
      baseRevision: 1,
      deviceId: 'dev-a',
      deletedAt: '2026-12-12T12:00:00.000Z',
      updatedAt: '2026-12-12T12:00:00.000Z',
    });
    const remoteActive = makeAttendance({
      id: 'att-remote',
      date: '2026-12-12',
      slotId: 'slot-lab',
      status: 'PRESENT',
      revision: 2,
      baseRevision: 1,
      deviceId: 'dev-b',
      updatedAt: '2026-12-12T11:30:00.000Z',
    });

    const result = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [remoteActive],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [
        {
          opId: `user-1:attendanceRecords:${dedupKey}`,
          ownerUid: 'user-1',
          collection: 'attendanceRecords',
          docId: dedupKey,
          operation: 'delete',
          payloadJson: JSON.stringify(localDeletedPayload),
          clientUpdatedAt: '2026-12-12T12:00:00.000Z',
          revision: 2,
          status: 'pending',
          attempts: 0,
          createdAt: '2026-12-12T12:00:00.000Z',
        },
      ],
      localTombstones: {
        attendanceRecords: {
          [dedupKey]: '2026-12-12T12:00:00.000Z',
        },
      },
      localDeviceId: 'dev-a',
    });

    assert.equal(result.unresolvedConflicts.length, 1);
    const conflict = result.unresolvedConflicts[0];
    const keepDeleted = resolveConflictChoice({
      conflict,
      choice: 'local',
      deviceId: 'dev-a',
      nowISO: '2026-12-12T13:00:00.000Z',
    });
    assert.equal(keepDeleted.deletedAt, '2026-12-12T12:00:00.000Z');
    assert.equal(keepDeleted.revision, 3);

    const keepActive = resolveConflictChoice({
      conflict,
      choice: 'remote',
      deviceId: 'dev-a',
      nowISO: '2026-12-12T13:00:00.000Z',
    });
    assert.equal(keepActive.deletedAt, undefined);
    assert.equal(keepActive.status, 'PRESENT');
    assert.equal(keepActive.revision, 3);
  });

  it('preserves records across multiple semesters (Sem 3, Sem 4, Sem 5) and stays idempotent on duplicate syncs', () => {
    const sem3 = makeAttendance({
      id: 'att-sem3',
      semesterId: 'sem-3',
      date: '2026-09-10',
      slotId: 'slot-s3',
      syncStatus: 'synced',
      revision: 1,
      baseRevision: 1,
    });
    const sem4 = makeAttendance({
      id: 'att-sem4',
      semesterId: 'sem-4',
      date: '2026-10-15',
      slotId: 'slot-s4',
      syncStatus: 'synced',
      revision: 1,
      baseRevision: 1,
    });
    const sem5 = makeAttendance({
      id: 'att-sem5',
      semesterId: 'sem-5',
      date: '2026-12-13',
      slotId: 'slot-s5',
      syncStatus: 'pending',
      revision: 2,
      baseRevision: 1,
    });

    const firstPass = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [sem3, sem4, sem5] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [sem3, sem4],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [],
      localDeviceId: 'dev-a',
    });

    assert.equal(firstPass.mergedState.attendanceRecords.length, 3);
    assert.equal(firstPass.unresolvedConflicts.length, 0);
    assert.equal(firstPass.dirtyCollections.attendanceRecords.length, 1);

    const converged = firstPass.mergedState.attendanceRecords.map((r) => ({
      ...r,
      syncStatus: 'synced',
      baseRevision: r.revision ?? 1,
      lastSyncedRev: r.revision ?? 1,
    }));
    const duplicatePass = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: converged }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: converged,
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [],
      localDeviceId: 'dev-a',
    });

    assert.equal(duplicatePass.mergedState.attendanceRecords.length, 3);
    assert.equal(duplicatePass.unresolvedConflicts.length, 0);
    assert.equal(duplicatePass.dirtyCollections.attendanceRecords.length, 0);
  });

  it('fast-forwards local to cloud without conflict when local.rev > cloud.rev and cloud.rev === lastSyncedRev (same device 1s apart)', () => {
    const dedupKey = getAttendanceDedupKey('2026-12-13', 'slot-work');
    const localRec = makeAttendance({
      id: 'att-5',
      date: '2026-12-13',
      slotId: 'slot-work',
      status: 'ABSENT',
      revision: 5,
      baseRevision: 4,
      lastSyncedRev: 4,
      deviceId: 'dev-phone',
      syncStatus: 'pending',
      updatedAt: '2026-12-13T09:15:01.000Z',
    });
    const cloudRec = makeAttendance({
      id: 'att-4',
      date: '2026-12-13',
      slotId: 'slot-work',
      status: 'PRESENT',
      revision: 4,
      baseRevision: 4,
      deviceId: 'dev-phone',
      syncStatus: 'synced',
      updatedAt: '2026-12-13T09:15:00.000Z',
    });

    const result = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [localRec] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [cloudRec],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [],
      localDeviceId: 'dev-phone',
    });

    assert.equal(result.unresolvedConflicts.length, 0);
    assert.equal(result.dirtyCollections.attendanceRecords.length, 1);
    assert.equal(result.dirtyCollections.attendanceRecords[0]?.status, 'ABSENT');
    assert.equal(result.dirtyCollections.attendanceRecords[0]?.revision, 5);
    assert.equal(result.dirtyCollections.attendanceRecords[0]?.lastSyncedRev, 4);

    assert.equal(
      isTrueDivergentConflict({
        recordKey: dedupKey,
        date: '2026-12-13',
        slotId: 'slot-work',
        subjectId: 'sub-1',
        localRecord: localRec,
        remoteRecord: cloudRec,
        detectedAt: '2026-12-13T09:15:02.000Z',
      }),
      false,
    );
  });

  it('shows conflict UI ONLY when both local and cloud changed since lastSyncedRev across distinct devices', () => {
    const dedupKey = getAttendanceDedupKey('2026-12-13', 'slot-work');
    const localRec = makeAttendance({
      date: '2026-12-13',
      slotId: 'slot-work',
      status: 'ABSENT',
      revision: 5,
      baseRevision: 4,
      lastSyncedRev: 4,
      deviceId: 'dev-phone-1',
      syncStatus: 'pending',
    });
    const cloudRec = makeAttendance({
      date: '2026-12-13',
      slotId: 'slot-work',
      status: 'PRESENT',
      revision: 5,
      baseRevision: 4,
      deviceId: 'dev-phone-2',
      syncStatus: 'synced',
    });

    assert.equal(
      isTrueDivergentConflict({
        recordKey: dedupKey,
        date: '2026-12-13',
        slotId: 'slot-work',
        subjectId: 'sub-1',
        localRecord: localRec,
        remoteRecord: cloudRec,
        detectedAt: '2026-12-13T09:15:02.000Z',
      }),
      true,
    );
  });

  it('auto-resolves when BOTH local (NOT_MARKED soft-deleted Rev 1) and cloud (PRESENT soft-deleted Rev 6) are soft-deleted by keeping higher revision', () => {
    const dedupKey = getAttendanceDedupKey('2026-12-13', 'slot-mxlkgk3e-89g54');
    const detId = getDeterministicAttendanceId('2026-12-13', 'slot-mxlkgk3e-89g54', '63837');
    assert.equal(detId, '2026-12-13__slot-mxlkgk3e-89g54__63837');

    const localTombstoneRec = makeAttendance({
      id: detId,
      date: '2026-12-13',
      slotId: 'slot-mxlkgk3e-89g54',
      subjectCode: '63837',
      status: 'NOT_MARKED',
      revision: 1,
      editCount: 0,
      deviceId: 'dev-phone',
      updatedAt: '2026-12-13T09:31:39.000Z',
      deletedAt: '2026-12-13T09:31:39.000Z',
    });
    const cloudSoftDeleted = makeAttendance({
      id: 'att-cloud-6',
      date: '2026-12-13',
      slotId: 'slot-mxlkgk3e-89g54',
      subjectCode: '63837',
      status: 'PRESENT',
      revision: 6,
      editCount: 4,
      deviceId: 'dev-phone',
      updatedAt: '2026-12-13T09:31:39.000Z',
      deletedAt: '2026-12-13T09:31:39.000Z',
    });

    assert.equal(
      isTrueDivergentConflict({
        recordKey: dedupKey,
        date: '2026-12-13',
        slotId: 'slot-mxlkgk3e-89g54',
        subjectId: 'sub-1',
        localRecord: localTombstoneRec,
        remoteRecord: cloudSoftDeleted,
        detectedAt: '2026-12-13T09:32:00.000Z',
      }),
      false,
    );

    const result = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [cloudSoftDeleted],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [],
      localTombstones: {
        attendanceRecords: {
          [dedupKey]: '2026-12-13T09:31:39.000Z',
        },
      },
      localWatermarks: {
        [dedupKey]: {
          id: detId,
          revision: 6,
          baseRevision: 5,
          lastSyncedRev: 5,
          editCount: 4,
          deletedAt: '2026-12-13T09:31:39.000Z',
        },
      },
      localDeviceId: 'dev-phone',
    });

    assert.equal(result.unresolvedConflicts.length, 0);
    assert.equal(result.conflictsResolved, 1);
    assert.deepEqual(result.deletedIds.attendanceRecords, [dedupKey]);
  });

  it('fast-forwards without conflict when an already-synced tombstone (Web Rev 2) is later superseded by another device (Phone PRESENT Rev 7)', () => {
    const dedupKey = getAttendanceDedupKey('2026-12-13', 'slot-mxlkgk3e-89g54');
    const cloudPresent = makeAttendance({
      id: dedupKey,
      date: '2026-12-13',
      slotId: 'slot-mxlkgk3e-89g54',
      subjectCode: '63837',
      status: 'PRESENT',
      revision: 7,
      baseRevision: 7,
      editCount: 2,
      deviceId: 'dev-mxkox039',
      syncStatus: 'synced',
      updatedAt: '2026-12-13T09:49:22.814Z',
    });

    const result = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [cloudPresent],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [],
      localTombstones: {
        attendanceRecords: {
          [dedupKey]: '2026-12-13T09:39:20.000Z',
        },
      },
      localWatermarks: {
        [dedupKey]: {
          id: dedupKey,
          revision: 2,
          baseRevision: 1,
          lastSyncedRev: 2,
          editCount: 1,
          deletedAt: '2026-12-13T09:39:20.000Z',
        },
      },
      localDeviceId: 'dev-mxkl21wo',
    });

    assert.equal(result.unresolvedConflicts.length, 0);
    assert.equal(result.mergedState.attendanceRecords.length, 1);
    assert.equal(result.mergedState.attendanceRecords[0]?.status, 'PRESENT');
    assert.equal(result.mergedState.attendanceRecords[0]?.revision, 7);
    assert.equal(
      isTrueDivergentConflict({
        recordKey: dedupKey,
        date: '2026-12-13',
        slotId: 'slot-mxlkgk3e-89g54',
        subjectId: 'sub-1',
        localRecord: makeAttendance({
          id: dedupKey,
          date: '2026-12-13',
          slotId: 'slot-mxlkgk3e-89g54',
          status: 'NOT_MARKED',
          revision: 2,
          editCount: 1,
          deviceId: 'dev-mxkl21wo',
          syncStatus: 'synced',
          updatedAt: '2026-12-13T09:39:20.000Z',
          deletedAt: '2026-12-13T09:39:20.000Z',
        }),
        remoteRecord: cloudPresent,
        detectedAt: '2026-12-13T09:50:00.000Z',
      }),
      false,
    );
  });

  it('does NOT re-dirty synced profile/semesters/subjects/slots/holidays when remote contains Firestore sync metadata', () => {
    const profile = {
      id: 'profile-1',
      studentName: 'Vishvam',
      collegeName: 'LDRP',
      department: 'CE',
      semester: 'Semester 5',
      division: 'P',
      batch: 'P1',
      academicYear: '2026-27',
      defaultTargetPercentage: 75,
      onboardingCompleted: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const semester = {
      id: 'sem-5',
      name: 'Semester 5',
      startDate: '2026-07-01',
      endDate: '2026-12-31',
      isActive: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const subject = {
      id: 'sub-1',
      semesterId: 'sem-5',
      code: 'CS501',
      name: 'DBMS',
      color: '#285900',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const slot = {
      id: 'slot-1',
      semesterId: 'sem-5',
      subjectId: 'sub-1',
      dayOfWeek: 1,
      startTime: '09:00',
      endTime: '10:00',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const holiday = {
      id: 'hol-1',
      semesterId: 'sem-5',
      date: '2026-12-25',
      title: 'Holiday',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const withCloudMeta = (obj) => ({
      ...obj,
      ownerUid: 'uid-123',
      deviceId: 'dev-1',
      revision: 1,
      cloudSyncedAt: { seconds: 1797150000, nanoseconds: 0 },
    });

    const local = makeBaseState({
      profile,
      semesters: [semester],
      subjects: [subject],
      slots: [slot],
      holidays: [holiday],
    });

    const res = reconcileStateSnapshots({
      local,
      remote: {
        profile: withCloudMeta(profile),
        settings: withCloudMeta(local.settings),
        semesters: [withCloudMeta(semester)],
        subjects: [withCloudMeta(subject)],
        slots: [withCloudMeta(slot)],
        attendanceRecords: [],
        holidays: [withCloudMeta(holiday)],
        exceptions: [],
      },
      pendingOutbox: [],
      localDeviceId: 'dev-1',
    });

    assert.equal(res.conflictsResolved, 0);
    assert.equal(res.dirtyCollections.profile, false);
    assert.equal(res.dirtyCollections.settings, false);
    assert.equal(res.dirtyCollections.semesters.length, 0);
    assert.equal(res.dirtyCollections.subjects.length, 0);
    assert.equal(res.dirtyCollections.slots.length, 0);
    assert.equal(res.dirtyCollections.holidays.length, 0);
    assert.equal(res.dirtyCollections.exceptions.length, 0);
  });

  it('retains createdAt, semesterId, and subjectId on soft-deleted attendance tombstones via watermarks', () => {
    const dedupKey = getAttendanceDedupKey('2026-12-13', 'slot-1');
    const res = reconcileStateSnapshots({
      local: makeBaseState({ attendanceRecords: [] }),
      remote: {
        profile: null,
        settings: null,
        semesters: [],
        subjects: [],
        slots: [],
        attendanceRecords: [
          makeAttendance({
            id: 'att_2026-12-13_slot-1',
            semesterId: 'sem-5',
            subjectId: 'sub-1',
            slotId: 'slot-1',
            date: '2026-12-13',
            status: 'PRESENT',
            revision: 2,
            createdAt: '2026-12-13T04:00:00.000Z',
            updatedAt: '2026-12-13T05:00:00.000Z',
            deviceId: 'dev-1',
          }),
        ],
        holidays: [],
        exceptions: [],
      },
      pendingOutbox: [
        {
          opId: 'op-del-tombstone',
          ownerUid: 'uid-1',
          collection: 'attendanceRecords',
          docId: dedupKey,
          operation: 'delete',
          payloadJson: '{}',
          clientUpdatedAt: '2026-12-13T06:00:00.000Z',
          revision: 3,
          attempts: 0,
          status: 'pending',
        },
      ],
      localTombstones: {
        attendanceRecords: {
          [dedupKey]: '2026-12-13T06:00:00.000Z',
        },
      },
      localWatermarks: {
        [dedupKey]: {
          id: 'att_2026-12-13_slot-1',
          semesterId: 'sem-5',
          subjectId: 'sub-1',
          createdAt: '2026-12-13T04:00:00.000Z',
          revision: 3,
          baseRevision: 2,
          lastSyncedRev: 2,
          editCount: 2,
          deletedAt: '2026-12-13T06:00:00.000Z',
        },
      },
      localDeviceId: 'dev-1',
    });

    assert.equal(res.dirtyCollections.attendanceRecords.length, 1);
    const tombstone = res.dirtyCollections.attendanceRecords[0];
    assert.equal(tombstone.semesterId, 'sem-5');
    assert.equal(tombstone.subjectId, 'sub-1');
    assert.equal(tombstone.createdAt, '2026-12-13T04:00:00.000Z');
    assert.equal(tombstone.deletedAt, '2026-12-13T06:00:00.000Z');
  });

  it('preserves cloud revisions and original createdAt across all entity collections and settings on reconcile', () => {
    const tOldCreated = '2026-11-01T00:00:00.000Z';
    const tCloudUpdated = '2026-12-10T10:00:00.000Z';
    const tLocalNewer = '2026-12-12T12:00:00.000Z';

    const local = makeBaseState({
      profile: {
        id: 'profile-1',
        studentName: 'Vishvam Updated',
        collegeName: 'LDRP',
        department: 'CE',
        semester: 'Semester 5',
        division: 'P',
        batch: 'P1',
        academicYear: '2026-27',
        defaultTargetPercentage: 75,
        onboardingCompleted: true,
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: tLocalNewer,
        revision: 1,
      },
      semesters: [
        {
          id: 'sem-5',
          name: 'Semester 5 Local Edit',
          startDate: '2026-07-01',
          endDate: '2026-12-31',
          isActive: true,
          createdAt: '2026-12-12T00:00:00.000Z',
          updatedAt: tLocalNewer,
          revision: 1,
        },
      ],
      holidays: [
        {
          id: 'hol-1',
          semesterId: 'sem-5',
          date: '2026-12-25',
          title: 'Christmas Updated',
          createdAt: '2026-12-12T00:00:00.000Z',
          updatedAt: tLocalNewer,
          revision: 1,
        },
      ],
      settings: {
        theme: 'dark',
        splitTheoryPractical: true,
        lowAttendanceAlerts: true,
        updatedAt: tLocalNewer,
        revision: 1,
      },
    });

    const remote = {
      profile: {
        ...local.profile,
        studentName: 'Vishvam',
        createdAt: tOldCreated,
        updatedAt: tCloudUpdated,
        revision: 4,
      },
      settings: {
        theme: 'light',
        splitTheoryPractical: true,
        lowAttendanceAlerts: true,
        updatedAt: tCloudUpdated,
        revision: 6,
      },
      semesters: [
        {
          ...local.semesters[0],
          name: 'Semester 5',
          createdAt: tOldCreated,
          updatedAt: tCloudUpdated,
          revision: 3,
        },
      ],
      subjects: [],
      slots: [],
      attendanceRecords: [],
      holidays: [
        {
          ...local.holidays[0],
          title: 'Christmas',
          createdAt: tOldCreated,
          updatedAt: tCloudUpdated,
          revision: 5,
        },
      ],
      exceptions: [],
    };

    const res = reconcileStateSnapshots({
      local,
      remote,
      pendingOutbox: [],
      localDeviceId: 'dev-1',
    });

    assert.equal(res.dirtyCollections.profile, true);
    assert.equal(res.mergedState.profile?.createdAt, tOldCreated);
    assert.equal(res.mergedState.profile?.revision, 5);

    assert.equal(res.dirtyCollections.settings, true);
    assert.equal(res.mergedState.settings.revision, 7);

    assert.equal(res.dirtyCollections.semesters[0]?.createdAt, tOldCreated);
    assert.equal(res.dirtyCollections.semesters[0]?.revision, 4);

    assert.equal(res.dirtyCollections.holidays[0]?.createdAt, tOldCreated);
    assert.equal(res.dirtyCollections.holidays[0]?.revision, 6);
  });
});
