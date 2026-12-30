import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const projectId = 'attendanceos-rules-test';
const stamp = '2026-05-01T12:00:00.000Z';
const ownerA = 'student-a';
const ownerB = 'student-b';
let environment;

const cloudMetadata = (ownerUid, revision = 1) => ({
  ownerUid,
  deviceId: 'emulator-device',
  revision,
  cloudSyncedAt: Timestamp.fromDate(new Date(stamp)),
});

const profile = (ownerUid, overrides = {}) => ({
  id: 'profile-1',
  studentName: 'Sample Student',
  collegeName: 'Test College',
  department: 'Computer Science',
  semester: 'Semester 4',
  division: 'A',
  batch: 'B1',
  academicYear: '2025-26',
  defaultTargetPercentage: 75,
  onboardingCompleted: true,
  createdAt: stamp,
  updatedAt: stamp,
  ...cloudMetadata(ownerUid),
  ...overrides,
});

const settings = (ownerUid, overrides = {}) => ({
  theme: 'light',
  splitTheoryPractical: true,
  lowAttendanceAlerts: true,
  updatedAt: stamp,
  ...cloudMetadata(ownerUid),
  ...overrides,
});

const semester = (ownerUid, id, overrides = {}) => ({
  id,
  name: id === 'sem-3' ? 'Semester 3' : 'Semester 4',
  startDate: '2025-01-01',
  endDate: '2025-06-30',
  isActive: id === 'sem-4',
  createdAt: stamp,
  updatedAt: stamp,
  ...cloudMetadata(ownerUid),
  ...overrides,
});

const subject = (ownerUid, overrides = {}) => ({
  id: 'subject-4a',
  semesterId: 'sem-4',
  code: 'CS401',
  name: 'Algorithms',
  color: '#285900',
  credits: 4,
  targetPercentage: 75,
  instructor: 'Faculty',
  createdAt: stamp,
  updatedAt: stamp,
  ...cloudMetadata(ownerUid),
  ...overrides,
});

const timetableSlot = (ownerUid, overrides = {}) => ({
  id: 'slot-4a',
  semesterId: 'sem-4',
  subjectId: 'subject-4a',
  dayOfWeek: 1,
  startTime: '09:00',
  endTime: '10:00',
  room: 'A-101',
  slotType: 'lecture',
  isVerified: true,
  createdAt: stamp,
  updatedAt: stamp,
  ...cloudMetadata(ownerUid),
  ...overrides,
});

const attendance = (ownerUid, overrides = {}) => ({
  id: 'attendance-record-1',
  semesterId: 'sem-4',
  subjectId: 'subject-4a',
  slotId: 'slot-4a',
  date: '2025-04-21',
  status: 'PRESENT',
  slotType: 'lecture',
  startTime: '09:00',
  endTime: '10:00',
  subjectCode: 'CS401',
  subjectName: 'Algorithms',
  markedAt: stamp,
  createdAt: stamp,
  updatedAt: stamp,
  editCount: 0,
  baseRevision: 0,
  syncStatus: 'pending',
  ...cloudMetadata(ownerUid),
  ...overrides,
});

const holiday = (ownerUid, overrides = {}) => ({
  id: 'holiday-4a',
  semesterId: 'sem-4',
  date: '2025-05-01',
  title: 'Holiday',
  createdAt: stamp,
  updatedAt: stamp,
  ...cloudMetadata(ownerUid),
  ...overrides,
});

const exception = (ownerUid, overrides = {}) => ({
  id: 'exception-4a',
  semesterId: 'sem-4',
  date: '2025-04-22',
  slotId: 'slot-4a',
  subjectId: 'subject-4a',
  type: 'rescheduled',
  newStartTime: '11:00',
  newEndTime: '12:00',
  reason: 'Room change',
  createdAt: stamp,
  updatedAt: stamp,
  ...cloudMetadata(ownerUid),
  ...overrides,
});

const paths = {
  profile: (uid) => `users/${uid}/meta/profile`,
  settings: (uid) => `users/${uid}/meta/settings`,
  semester: (uid, id) => `users/${uid}/semesters/${id}`,
  subject: (uid, id) => `users/${uid}/subjects/${id}`,
  slot: (uid, id) => `users/${uid}/timetableSlots/${id}`,
  attendance: (uid, date = '2025-04-21', slotId = 'slot-4a') =>
    `users/${uid}/attendanceRecords/${date}__${slotId}`,
  holiday: (uid, id) => `users/${uid}/holidays/${id}`,
  exception: (uid, id) => `users/${uid}/exceptions/${id}`,
};

async function seed(path, data) {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), path), data);
  });
}

before(async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  environment = await initializeTestEnvironment({
    projectId,
    firestore: { host: '127.0.0.1', port: 8085, rules },
  });
});

beforeEach(async () => environment.clearFirestore());
after(async () => environment?.cleanup());

test('unauthenticated clients cannot read or write user data', async () => {
  const db = environment.unauthenticatedContext().firestore();
  await seed(paths.profile(ownerA), profile(ownerA));
  await assertFails(getDoc(doc(db, paths.profile(ownerA))));
  await assertFails(setDoc(doc(db, paths.profile(ownerA)), profile(ownerA)));
});

test('a user can access their own records but cannot access another UID', async () => {
  await seed(paths.profile(ownerA), profile(ownerA));
  await seed(paths.profile(ownerB), profile(ownerB));
  const dbA = environment.authenticatedContext(ownerA).firestore();
  await assertSucceeds(getDoc(doc(dbA, paths.profile(ownerA))));
  await assertFails(getDoc(doc(dbA, paths.profile(ownerB))));
  await assertFails(updateDoc(doc(dbA, paths.profile(ownerB)), { studentName: 'Stolen' }));
  await assertFails(deleteDoc(doc(dbA, paths.profile(ownerB))));
});

test('valid app-shaped documents can be created in each supported collection', async () => {
  const db = environment.authenticatedContext(ownerA).firestore();
  const validDocuments = [
    [paths.profile(ownerA), profile(ownerA)],
    [paths.settings(ownerA), settings(ownerA)],
    [paths.semester(ownerA, 'sem-4'), semester(ownerA, 'sem-4')],
    [paths.subject(ownerA, 'subject-4a'), subject(ownerA)],
    [paths.slot(ownerA, 'slot-4a'), timetableSlot(ownerA)],
    [paths.attendance(ownerA), attendance(ownerA)],
    [paths.holiday(ownerA, 'holiday-4a'), holiday(ownerA)],
    [paths.exception(ownerA, 'exception-4a'), exception(ownerA)],
  ];

  for (const [path, data] of validDocuments) {
    await assertSucceeds(setDoc(doc(db, path), data), `create ${path}`);
  }
});

test('create and update validators enforce schema, immutable creation time, and ownership', async () => {
  const db = environment.authenticatedContext(ownerA).firestore();
  const profileRef = doc(db, paths.profile(ownerA));
  await assertSucceeds(setDoc(profileRef, profile(ownerA)));
  await assertSucceeds(updateDoc(profileRef, {
    defaultTargetPercentage: 80,
    updatedAt: '2025-05-02T12:00:00.000Z',
    revision: 2,
    cloudSyncedAt: Timestamp.fromDate(new Date('2025-05-02T12:00:00.000Z')),
  }));
  await assertFails(updateDoc(profileRef, { createdAt: '2025-05-02T12:00:00.000Z', revision: 3 }));
  await assertFails(updateDoc(profileRef, { ownerUid: ownerB, revision: 3 }));
  await assertFails(setDoc(doc(db, paths.profile(ownerA)), profile(ownerA, { unexpected: true })));
  await assertFails(setDoc(doc(db, paths.profile(ownerA)), profile(ownerA, { ownerUid: ownerB })));
  await assertFails(setDoc(doc(db, paths.profile(ownerA)), profile(ownerA, { defaultTargetPercentage: '75' })));
  await assertFails(updateDoc(profileRef, {
    updatedAt: Timestamp.fromDate(new Date(stamp)),
    revision: 3,
  }));
  await assertFails(updateDoc(profileRef, { collegeName: deleteField(), revision: 3 }));
});

test('collection validators reject invalid fields and data types on create and update', async () => {
  const db = environment.authenticatedContext(ownerA).firestore();
  await assertFails(setDoc(doc(db, paths.semester(ownerA, 'sem-bad')), semester(ownerA, 'sem-bad', { isActive: 'yes' })));
  await assertFails(setDoc(doc(db, paths.subject(ownerA, 'subject-bad')), subject(ownerA, { credits: '4' })));
  await assertFails(setDoc(doc(db, paths.slot(ownerA, 'slot-bad')), timetableSlot(ownerA, { dayOfWeek: 9 })));
  await assertFails(setDoc(doc(db, paths.holiday(ownerA, 'holiday-bad')), holiday(ownerA, { date: '2025-13-40' })));
  await assertFails(setDoc(doc(db, paths.exception(ownerA, 'exception-bad')), exception(ownerA, { type: 'demo' })));
  await assertFails(setDoc(doc(db, paths.settings(ownerA)), settings(ownerA, { theme: 'system' })));
  await assertFails(setDoc(doc(db, paths.holiday(ownerA, 'date-bad')), holiday(ownerA, {
    id: 'date-bad',
    date: '2025-13-40',
  })));

  const settingsRef = doc(db, paths.settings(ownerA));
  await assertSucceeds(setDoc(settingsRef, settings(ownerA)));
  await assertFails(updateDoc(settingsRef, {
    splitTheoryPractical: 'false',
    updatedAt: '2025-05-02T12:00:00.000Z',
    revision: 2,
  }));
});

test('attendance validates every required identity field, status, date, and composite document ID', async () => {
  const db = environment.authenticatedContext(ownerA).firestore();
  const valid = attendance(ownerA);
  await assertSucceeds(setDoc(doc(db, paths.attendance(ownerA)), valid));

  const invalidPayloads = [
    { semesterId: '' },
    { semesterId: 4 },
    { subjectId: '' },
    { subjectId: 401 },
    { slotId: '' },
    { slotId: 4 },
    { date: '04/21/2025' },
    { date: '2025-02-31' },
    { date: '2025-13-21' },
    { status: 'LATE' },
    { id: 10 },
  ];
  for (const overrides of invalidPayloads) {
    await assertFails(setDoc(doc(db, paths.attendance(ownerA)), { ...valid, ...overrides }));
  }
  await assertFails(setDoc(doc(db, paths.attendance(ownerA, '2025-04-21', 'wrong-slot')), valid));
  await assertFails(setDoc(doc(db, paths.attendance(ownerA, '2025-13-21', 'slot-4a')), {
    ...valid,
    date: '2025-13-21',
  }));

  const attendanceRef = doc(db, paths.attendance(ownerA));
  await assertFails(updateDoc(attendanceRef, {
    semesterId: 42,
    updatedAt: '2025-05-02T12:00:00.000Z',
    revision: 2,
  }));
  await assertFails(updateDoc(attendanceRef, {
    slotId: 'changed-slot',
    updatedAt: '2025-05-02T12:00:00.000Z',
    revision: 2,
  }));
});

test('attendance revisions cannot decrease; equal and increasing revisions are accepted', async () => {
  const db = environment.authenticatedContext(ownerA).firestore();
  const attendanceRef = doc(db, paths.attendance(ownerA));
  await assertSucceeds(setDoc(attendanceRef, attendance(ownerA, { revision: 4 })));
  await assertFails(updateDoc(attendanceRef, {
    revision: 3,
    updatedAt: '2025-05-02T12:00:00.000Z',
  }));
  await assertSucceeds(updateDoc(attendanceRef, {
    revision: 4,
    updatedAt: '2025-05-02T12:00:00.000Z',
  }));
  await assertSucceeds(updateDoc(attendanceRef, {
    revision: 5,
    updatedAt: '2025-05-03T12:00:00.000Z',
  }));
});

test('legacy unstamped documents can be owner-stamped, but stamped ownership is immutable', async () => {
  const path = paths.attendance(ownerA);
  const legacyRecord = attendance(ownerA, { revision: 1 });
  delete legacyRecord.ownerUid;
  await seed(path, legacyRecord);
  const dbA = environment.authenticatedContext(ownerA).firestore();
  await assertSucceeds(updateDoc(doc(dbA, path), {
    ownerUid: ownerA,
    revision: 2,
    updatedAt: '2025-05-02T12:00:00.000Z',
  }));
  await assertFails(updateDoc(doc(dbA, path), {
    ownerUid: ownerB,
    revision: 3,
    updatedAt: '2025-05-03T12:00:00.000Z',
  }));
});

test('owners may delete their own records, but another UID cannot delete them', async () => {
  const path = paths.semester(ownerA, 'sem-delete-test');
  await seed(path, semester(ownerA, 'sem-delete-test'));
  const dbA = environment.authenticatedContext(ownerA).firestore();
  const dbB = environment.authenticatedContext(ownerB).firestore();
  await assertFails(deleteDoc(doc(dbB, path)));
  await assertSucceeds(deleteDoc(doc(dbA, path)));
});

test('Semester 3 and Semester 4 records remain accessible and are not altered by the rules', async () => {
  const sem3Path = paths.semester(ownerA, 'sem-3');
  const sem4Path = paths.semester(ownerA, 'sem-4');
  await seed(sem3Path, semester(ownerA, 'sem-3'));
  await seed(sem4Path, semester(ownerA, 'sem-4'));
  const dbA = environment.authenticatedContext(ownerA).firestore();
  const sem3 = await assertSucceeds(getDoc(doc(dbA, sem3Path)));
  const sem4 = await assertSucceeds(getDoc(doc(dbA, sem4Path)));
  assert.equal(sem3.data()?.name, 'Semester 3');
  assert.equal(sem4.data()?.name, 'Semester 4');
});

test('demo and unspecified paths are denied', async () => {
  const dbA = environment.authenticatedContext(ownerA).firestore();
  await assertFails(getDoc(doc(dbA, 'demoData/sample')));
  await assertFails(setDoc(doc(dbA, 'demoData/sample'), { label: 'DEMO' }));
  await assertFails(getDoc(doc(dbA, `users/${ownerA}/demoData/sample`)));
  await assertFails(setDoc(doc(dbA, `users/${ownerA}/demoData/sample`), { label: 'DEMO' }));
  await assertFails(getDocs(collection(dbA, `users/${ownerA}/privateNotes`)));
});

test('soft-deleted attendance tombstones allow empty semesterId/subjectId while active records require them', async () => {
  const dbA = environment.authenticatedContext(ownerA).firestore();
  const activeKey = '2025-04-21__slot-active';
  const activeRef = doc(dbA, paths.attendance(ownerA, '2025-04-21', 'slot-active'));
  await assertFails(
    setDoc(activeRef, {
      ...attendance(ownerA, { slotId: 'slot-active', semesterId: '', subjectId: '' }),
    }),
  );

  const tombRef = doc(dbA, paths.attendance(ownerA, '2025-04-21', 'slot-tomb'));
  await assertSucceeds(
    setDoc(tombRef, {
      ...attendance(ownerA, {
        id: 'att_2025-04-21_slot-tomb',
        slotId: 'slot-tomb',
        semesterId: '',
        subjectId: '',
        status: 'NOT_MARKED',
        deletedAt: '2025-05-02T10:00:00.000Z',
        updatedAt: '2025-05-02T10:00:00.000Z',
        revision: 2,
      }),
    }),
  );
  assert.ok(activeKey);
});

test('holiday and profile updates require preserved createdAt and monotonic revision', async () => {
  const dbA = environment.authenticatedContext(ownerA).firestore();
  const holRef = doc(dbA, paths.holiday(ownerA, 'holiday-4a'));
  await assertSucceeds(setDoc(holRef, holiday(ownerA, { revision: 3 })));
  await assertFails(
    setDoc(holRef, holiday(ownerA, { revision: 1, updatedAt: '2025-05-02T12:00:00.000Z' }), {
      merge: true,
    }),
  );
  await assertFails(
    setDoc(
      holRef,
      holiday(ownerA, {
        revision: 4,
        createdAt: '2025-05-02T12:00:00.000Z',
        updatedAt: '2025-05-02T12:00:00.000Z',
      }),
      { merge: true },
    ),
  );
  await assertSucceeds(
    setDoc(holRef, holiday(ownerA, { revision: 4, updatedAt: '2025-05-02T12:00:00.000Z' }), {
      merge: true,
    }),
  );
});

test('all 8 synced document paths support create, read/pull, update, soft delete, and block cross-user reads', async () => {
  const dbA = environment.authenticatedContext(ownerA).firestore();
  const dbB = environment.authenticatedContext(ownerB).firestore();
  const t1 = '2026-05-01T12:00:00.000Z';
  const t2 = '2026-05-02T12:00:00.000Z';
  const t3 = '2026-05-03T12:00:00.000Z';

  const entries = [
    {
      path: paths.profile(ownerA),
      createDoc: profile(ownerA, { revision: 1, createdAt: t1, updatedAt: t1 }),
      updateDocData: {
        ...profile(ownerA, { studentName: 'Updated', revision: 2, createdAt: t1, updatedAt: t2 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t2)),
      },
      softDeleteDoc: null,
    },
    {
      path: paths.settings(ownerA),
      createDoc: settings(ownerA, { revision: 1, updatedAt: t1 }),
      updateDocData: {
        ...settings(ownerA, { theme: 'dark', revision: 2, updatedAt: t2 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t2)),
      },
      softDeleteDoc: null,
    },
    {
      path: paths.semester(ownerA, 'sem-4'),
      createDoc: semester(ownerA, 'sem-4', { revision: 1, createdAt: t1, updatedAt: t1 }),
      updateDocData: {
        ...semester(ownerA, 'sem-4', { name: 'Sem 4 Updated', revision: 2, createdAt: t1, updatedAt: t2 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t2)),
      },
      softDeleteDoc: {
        ...semester(ownerA, 'sem-4', { name: '', revision: 3, createdAt: t1, updatedAt: t3, deletedAt: t3 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t3)),
      },
    },
    {
      path: paths.subject(ownerA, 'subject-4a'),
      createDoc: subject(ownerA, { revision: 1, createdAt: t1, updatedAt: t1 }),
      updateDocData: {
        ...subject(ownerA, { name: 'Adv Algorithms', revision: 2, createdAt: t1, updatedAt: t2 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t2)),
      },
      softDeleteDoc: {
        ...subject(ownerA, { semesterId: '', name: '', revision: 3, createdAt: t1, updatedAt: t3, deletedAt: t3 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t3)),
      },
    },
    {
      path: paths.slot(ownerA, 'slot-4a'),
      createDoc: timetableSlot(ownerA, { revision: 1, createdAt: t1, updatedAt: t1 }),
      updateDocData: {
        ...timetableSlot(ownerA, { room: 'B-202', revision: 2, createdAt: t1, updatedAt: t2 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t2)),
      },
      softDeleteDoc: {
        ...timetableSlot(ownerA, { semesterId: '', subjectId: '', revision: 3, createdAt: t1, updatedAt: t3, deletedAt: t3 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t3)),
      },
    },
    {
      path: paths.attendance(ownerA),
      createDoc: attendance(ownerA, { revision: 1, baseRevision: 1, createdAt: t1, updatedAt: t1 }),
      updateDocData: {
        ...attendance(ownerA, { status: 'ABSENT', revision: 2, baseRevision: 2, createdAt: t1, updatedAt: t2 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t2)),
      },
      softDeleteDoc: {
        ...attendance(ownerA, {
          status: 'NOT_MARKED',
          revision: 3,
          baseRevision: 3,
          createdAt: t1,
          updatedAt: t3,
          deletedAt: t3,
        }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t3)),
      },
    },
    {
      path: paths.holiday(ownerA, 'holiday-4a'),
      createDoc: holiday(ownerA, { revision: 1, createdAt: t1, updatedAt: t1 }),
      updateDocData: {
        ...holiday(ownerA, { title: 'Updated Holiday', revision: 2, createdAt: t1, updatedAt: t2 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t2)),
      },
      softDeleteDoc: {
        ...holiday(ownerA, { semesterId: '', date: '', title: '', revision: 3, createdAt: t1, updatedAt: t3, deletedAt: t3 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t3)),
      },
    },
    {
      path: paths.exception(ownerA, 'exception-4a'),
      createDoc: exception(ownerA, { revision: 1, createdAt: t1, updatedAt: t1 }),
      updateDocData: {
        ...exception(ownerA, { reason: 'Moved', revision: 2, createdAt: t1, updatedAt: t2 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t2)),
      },
      softDeleteDoc: {
        ...exception(ownerA, { semesterId: '', date: '', revision: 3, createdAt: t1, updatedAt: t3, deletedAt: t3 }),
        cloudSyncedAt: Timestamp.fromDate(new Date(t3)),
      },
    },
  ];

  for (const item of entries) {
    const refA = doc(dbA, item.path);
    const refB = doc(dbB, item.path);
    await assertSucceeds(setDoc(refA, item.createDoc));
    const readBack = await assertSucceeds(getDoc(refA));
    assert.equal(readBack.exists(), true);
    await assertFails(getDoc(refB));
    await assertSucceeds(setDoc(refA, item.updateDocData, { merge: true }));
    await assertFails(
      setDoc(
        refA,
        {
          ...item.createDoc,
          revision: 1,
          updatedAt: t3,
          cloudSyncedAt: Timestamp.fromDate(new Date(t3)),
        },
        { merge: true },
      ),
    );
    if (item.softDeleteDoc) {
      await assertSucceeds(setDoc(refA, item.softDeleteDoc, { merge: true }));
    }
  }

  await assertFails(
    setDoc(
      doc(dbA, paths.slot(ownerA, 'slot-empty-time')),
      timetableSlot(ownerA, { id: 'slot-empty-time', startTime: '', endTime: '' }),
    ),
  );
  await assertFails(
    setDoc(
      doc(dbA, paths.attendance(ownerA, '2025-04-22', 'slot-4a')),
      attendance(ownerA, { date: '2025-04-22', startTime: '', endTime: '' }),
    ),
  );
});

test('supports activity slotType and validated timetable version metadata', async () => {
  const dbA = environment.authenticatedContext(ownerA).firestore();

  await assertSucceeds(
    setDoc(
      doc(dbA, paths.slot(ownerA, 'slot-activity-v2')),
      timetableSlot(ownerA, {
        id: 'slot-activity-v2',
        slotType: 'activity',
        batch: 'P1/P2',
        effectiveFrom: '2025-04-01',
        effectiveTo: '2025-06-30',
        timetableVersion: 2,
      }),
    ),
  );
  await assertSucceeds(
    setDoc(
      doc(dbA, paths.attendance(ownerA, '2025-04-23', 'slot-activity-v2')),
      attendance(ownerA, {
        slotId: 'slot-activity-v2',
        date: '2025-04-23',
        slotType: 'activity',
      }),
    ),
  );
  await assertSucceeds(
    setDoc(
      doc(dbA, paths.exception(ownerA, 'exception-activity')),
      exception(ownerA, {
        id: 'exception-activity',
        slotType: 'activity',
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, paths.slot(ownerA, 'slot-bad-eff-date')),
      timetableSlot(ownerA, {
        id: 'slot-bad-eff-date',
        effectiveFrom: 'bad-date',
      }),
    ),
  );
  await assertFails(
    setDoc(
      doc(dbA, paths.slot(ownerA, 'slot-bad-version')),
      timetableSlot(ownerA, {
        id: 'slot-bad-version',
        timetableVersion: 0,
      }),
    ),
  );
});

test('clean full setDoc update succeeds even when legacy doc held unexpected fields', async () => {
  await seed(
    paths.profile(ownerA),
    profile(ownerA, { legacyExtraField: 'stale-value', revision: 1 }),
  );
  const dbA = environment.authenticatedContext(ownerA).firestore();

  // Merging leaves legacyExtraField intact and fails hasOnlyRequiredFields; full set replaces cleanly.
  await assertFails(
    setDoc(
      doc(dbA, paths.profile(ownerA)),
      profile(ownerA, { revision: 2, updatedAt: '2025-05-02T12:00:00.000Z' }),
      { merge: true },
    ),
  );
  await assertSucceeds(
    setDoc(
      doc(dbA, paths.profile(ownerA)),
      profile(ownerA, { revision: 2, updatedAt: '2025-05-02T12:00:00.000Z' }),
    ),
  );
});

test('devices/{deviceId} allows owner ExpoPushToken registration and blocks invalid/cross-user access', async () => {
  const dbA = environment.authenticatedContext(ownerA).firestore();
  const dbB = environment.authenticatedContext(ownerB).firestore();
  const deviceRefA = doc(dbA, `users/${ownerA}/devices/dev-1`);
  const t1 = '2026-12-26T10:00:00.000Z';

  await assertSucceeds(
    setDoc(deviceRefA, {
      deviceId: 'dev-1',
      ownerUid: ownerA,
      expoPushToken: 'ExponentPushToken[valid-token-12345]',
      platform: 'android',
      appVersion: '1.0.0',
      runtimeVersion: 'fingerprint',
      channel: 'production',
      enabled: true,
      createdAt: t1,
      updatedAt: t1,
    }),
  );

  // Invalid token format rejected
  await assertFails(
    setDoc(doc(dbA, `users/${ownerA}/devices/dev-bad`), {
      deviceId: 'dev-bad',
      ownerUid: ownerA,
      expoPushToken: 'not-an-expo-token',
      platform: 'android',
      enabled: true,
      updatedAt: t1,
    }),
  );

  // Cross-user read/write denied
  await assertFails(getDoc(doc(dbB, `users/${ownerA}/devices/dev-1`)));
  await assertFails(deleteDoc(doc(dbB, `users/${ownerA}/devices/dev-1`)));
});
