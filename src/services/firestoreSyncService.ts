import {
  collection,
  deleteField,
  doc,
  FieldValue,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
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
  upsertOutboxFailures,
  type OutboxCommitRef,
} from '@/services/localDb';
import {
  classifyFirestoreSyncError,
  compareIsoTimestamps,
  computeBackoffDelayMs,
  getAttendanceDedupKey,
  isPermissionDeniedError,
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
const LOCAL_ECHO_SUPPRESSION_MS = 5000;
const DELTA_SYNC_LOOKBACK_MS = 5 * 60 * 1000;
let activeSyncPromise: Promise<SyncRunResult> | null = null;
let activeSyncUserId: string | null = null;
let lastLocalCloudWriteAtMs = 0;
let activeCloudWritesCount = 0;

export class SyncAuthRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncAuthRequiredError';
  }
}

export class CloudPayloadValidationError extends Error {
  public readonly code = 'invalid-argument';
  constructor(
    public readonly collectionName: SyncCollectionName,
    public readonly docId: string,
    public readonly field: string,
    public readonly reason: string,
  ) {
    super(`Invalid cloud payload for ${collectionName}/${docId} (${field}): ${reason}`);
    this.name = 'CloudPayloadValidationError';
  }
}

const DELETE_FIELD_SENTINEL = deleteField();

function isDeleteFieldSentinel(value: unknown): boolean {
  return value instanceof FieldValue && value.isEqual(DELETE_FIELD_SENTINEL);
}

function assertNoInvalidFirestoreValues(
  value: unknown,
  collectionName: SyncCollectionName,
  docId: string,
  path: string,
  forCleanSet: boolean,
): void {
  if (value === undefined) {
    throw new CloudPayloadValidationError(
      collectionName,
      docId,
      path || 'payload',
      'undefined values are not allowed in Firestore writes',
    );
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new CloudPayloadValidationError(
      collectionName,
      docId,
      path || 'payload',
      'non-finite number (NaN/Infinity) is not allowed in Firestore writes',
    );
  }
  if (forCleanSet && isDeleteFieldSentinel(value)) {
    throw new CloudPayloadValidationError(
      collectionName,
      docId,
      path || 'payload',
      'deleteField() sentinel cannot be used in a clean set() write without merge',
    );
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoInvalidFirestoreValues(
        value[i],
        collectionName,
        docId,
        `${path}[${i}]`,
        forCleanSet,
      );
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return;
    }
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assertNoInvalidFirestoreValues(
        v,
        collectionName,
        docId,
        path ? `${path}.${k}` : k,
        forCleanSet,
      );
    }
  }
}

export function validateNormalizedCloudPayload(params: {
  collection: SyncCollectionName;
  docId: string;
  userId: string;
  payload: Record<string, unknown>;
  forCleanSet?: boolean;
}): void {
  const { collection: col, docId, userId, payload, forCleanSet = true } = params;
  assertNoInvalidFirestoreValues(payload, col, docId, '', forCleanSet);

  if (payload.ownerUid !== userId) {
    throw new CloudPayloadValidationError(col, docId, 'ownerUid', 'ownerUid must match authenticated user');
  }
  if (typeof payload.deviceId !== 'string' || payload.deviceId.trim().length === 0) {
    throw new CloudPayloadValidationError(col, docId, 'deviceId', 'deviceId must be a non-empty string');
  }
  if (
    typeof payload.revision !== 'number' ||
    !Number.isInteger(payload.revision) ||
    payload.revision < 1
  ) {
    throw new CloudPayloadValidationError(col, docId, 'revision', 'revision must be an integer >= 1');
  }
  if (typeof payload.updatedAt !== 'string' || !STRICT_APP_ISO_RE.test(payload.updatedAt)) {
    throw new CloudPayloadValidationError(col, docId, 'updatedAt', 'updatedAt must be a strict UTC ISO timestamp');
  }
  if (
    col !== 'settings' &&
    (typeof payload.createdAt !== 'string' || !STRICT_APP_ISO_RE.test(payload.createdAt))
  ) {
    throw new CloudPayloadValidationError(col, docId, 'createdAt', 'createdAt must be a strict UTC ISO timestamp');
  }
  if (
    payload.deletedAt !== undefined &&
    !isDeleteFieldSentinel(payload.deletedAt) &&
    (typeof payload.deletedAt !== 'string' || !STRICT_APP_ISO_RE.test(payload.deletedAt))
  ) {
    throw new CloudPayloadValidationError(col, docId, 'deletedAt', 'deletedAt must be a strict UTC ISO timestamp');
  }

  if (col === 'attendanceRecords') {
    if (typeof payload.date !== 'string' || !STRICT_ISO_DATE_RE.test(payload.date)) {
      throw new CloudPayloadValidationError(col, docId, 'date', 'date must be YYYY-MM-DD');
    }
    if (typeof payload.slotId !== 'string' || payload.slotId.trim().length === 0) {
      throw new CloudPayloadValidationError(col, docId, 'slotId', 'slotId must be non-empty');
    }
    if (`${payload.date}__${payload.slotId}` !== docId) {
      throw new CloudPayloadValidationError(
        col,
        docId,
        'recordKey',
        `document ID must match date__slotId (${payload.date}__${payload.slotId})`,
      );
    }
    if (
      typeof payload.status !== 'string' ||
      !['PRESENT', 'ABSENT', 'CANCELLED', 'NOT_MARKED'].includes(payload.status)
    ) {
      throw new CloudPayloadValidationError(col, docId, 'status', 'invalid attendance status');
    }
    if (
      typeof payload.baseRevision !== 'number' ||
      !Number.isInteger(payload.baseRevision) ||
      payload.baseRevision < 0
    ) {
      throw new CloudPayloadValidationError(col, docId, 'baseRevision', 'baseRevision must be an integer >= 0');
    }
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
 * Recursively strips `undefined` properties because Cloud Firestore rejects undefined values,
 * while leaving non-plain instances (such as FieldValue sentinels or Timestamps) intact.
 */
export function stripUndefinedFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedFields(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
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

const STRICT_APP_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const STRICT_ISO_DATE_RE =
  /^\d{4}-(?:(?:01|03|05|07|08|10|12)-(?:0[1-9]|[12]\d|3[01])|(?:04|06|09|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-9]))$/;
const TIME_24_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback.slice(0, maxLen);
  const sliced = value.slice(0, maxLen);
  return sliced.length > 0 ? sliced : fallback.slice(0, maxLen);
}

function clampOptionalStringField(
  obj: Record<string, unknown>,
  field: string,
  maxLen: number,
): void {
  const val = obj[field];
  if (typeof val === 'string') {
    obj[field] = val.slice(0, maxLen);
  } else if (val !== null) {
    delete obj[field];
  }
}

function sanitizeIsoDate(value: unknown, fallbackDate = '2026-01-01'): string {
  if (typeof value === 'string') {
    const trimmed = value.trim().slice(0, 10);
    if (STRICT_ISO_DATE_RE.test(trimmed)) return trimmed;
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) {
      const candidate = new Date(ms).toISOString().slice(0, 10);
      if (STRICT_ISO_DATE_RE.test(candidate)) return candidate;
    }
  }
  return fallbackDate;
}

function clampBoundedNumberField(
  obj: Record<string, unknown>,
  field: string,
  minValue: number,
  maxValue: number,
): void {
  const val = obj[field];
  if (typeof val === 'number' && Number.isFinite(val)) {
    obj[field] = Math.min(maxValue, Math.max(minValue, val));
  } else if (val !== null) {
    delete obj[field];
  }
}

function sanitizeOptionalEnumField(
  obj: Record<string, unknown>,
  field: string,
  allowed: readonly string[],
): void {
  const val = obj[field];
  if (val === undefined || val === null) return;
  if (typeof val !== 'string' || !allowed.includes(val)) {
    delete obj[field];
  }
}

interface CloudDocMeta {
  revision?: number;
  createdAt?: string;
  date?: string;
  slotId?: string;
  semesterId?: string;
  subjectId?: string;
}

const ALLOWED_COLLECTION_KEYS: Record<SyncCollectionName, ReadonlySet<string>> = {
  profile: new Set([
    'id',
    'studentName',
    'collegeName',
    'department',
    'semester',
    'division',
    'batch',
    'academicYear',
    'defaultTargetPercentage',
    'onboardingCompleted',
    'createdAt',
    'updatedAt',
    'ownerUid',
    'deviceId',
    'revision',
    'cloudSyncedAt',
  ]),
  settings: new Set([
    'theme',
    'splitTheoryPractical',
    'lowAttendanceAlerts',
    'updatedAt',
    'ownerUid',
    'deviceId',
    'revision',
    'cloudSyncedAt',
  ]),
  semesters: new Set([
    'id',
    'name',
    'startDate',
    'endDate',
    'isActive',
    'createdAt',
    'updatedAt',
    'deletedAt',
    'ownerUid',
    'deviceId',
    'revision',
    'cloudSyncedAt',
  ]),
  subjects: new Set([
    'id',
    'semesterId',
    'code',
    'name',
    'color',
    'credits',
    'targetPercentage',
    'instructor',
    'createdAt',
    'updatedAt',
    'deletedAt',
    'ownerUid',
    'deviceId',
    'revision',
    'cloudSyncedAt',
  ]),
  timetableSlots: new Set([
    'id',
    'semesterId',
    'subjectId',
    'dayOfWeek',
    'startTime',
    'endTime',
    'room',
    'faculty',
    'division',
    'batch',
    'slotType',
    'isVerified',
    'effectiveFrom',
    'effectiveTo',
    'timetableVersion',
    'createdAt',
    'updatedAt',
    'deletedAt',
    'ownerUid',
    'deviceId',
    'revision',
    'cloudSyncedAt',
  ]),
  attendanceRecords: new Set([
    'id',
    'semesterId',
    'subjectId',
    'slotId',
    'date',
    'status',
    'slotType',
    'startTime',
    'endTime',
    'subjectCode',
    'subjectName',
    'notes',
    'markedAt',
    'createdAt',
    'updatedAt',
    'serverUpdatedAt',
    'editCount',
    'revision',
    'baseRevision',
    'deviceId',
    'syncStatus',
    'deletedAt',
    'ownerUid',
    'cloudSyncedAt',
  ]),
  holidays: new Set([
    'id',
    'semesterId',
    'date',
    'title',
    'createdAt',
    'updatedAt',
    'deletedAt',
    'ownerUid',
    'deviceId',
    'revision',
    'cloudSyncedAt',
  ]),
  exceptions: new Set([
    'id',
    'semesterId',
    'date',
    'slotId',
    'subjectId',
    'type',
    'newStartTime',
    'newEndTime',
    'newRoom',
    'newFaculty',
    'slotType',
    'division',
    'batch',
    'reason',
    'createdAt',
    'updatedAt',
    'deletedAt',
    'ownerUid',
    'deviceId',
    'revision',
    'cloudSyncedAt',
  ]),
};

function cloudMetaKey(collectionName: SyncCollectionName, docId: string): string {
  return `${collectionName}::${docId}`;
}

function toStrictIsoTimestamp(value: unknown, fallbackISO: string): string {
  if (typeof value === 'string') {
    if (STRICT_APP_ISO_RE.test(value)) return value;
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
  }
  if (STRICT_APP_ISO_RE.test(fallbackISO)) return fallbackISO;
  const fallbackMs = Date.parse(fallbackISO);
  return Number.isNaN(fallbackMs)
    ? new Date().toISOString()
    : new Date(fallbackMs).toISOString();
}

function sanitizeTimeField(
  obj: Record<string, unknown>,
  field: 'startTime' | 'endTime' | 'newStartTime' | 'newEndTime',
  fallbackRequired?: string,
): void {
  const val = obj[field];
  if (typeof val === 'string' && TIME_24_RE.test(val)) {
    return;
  }
  if (fallbackRequired) {
    obj[field] = fallbackRequired;
  } else {
    delete obj[field];
  }
}

function extractCloudDocMeta(raw: Record<string, unknown>): CloudDocMeta {
  return {
    revision:
      typeof raw.revision === 'number' && Number.isFinite(raw.revision)
        ? Math.trunc(raw.revision)
        : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    date: typeof raw.date === 'string' ? raw.date : undefined,
    slotId: typeof raw.slotId === 'string' ? raw.slotId : undefined,
    semesterId: typeof raw.semesterId === 'string' ? raw.semesterId : undefined,
    subjectId: typeof raw.subjectId === 'string' ? raw.subjectId : undefined,
  };
}

function filterAllowedFields(
  collectionName: SyncCollectionName,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const allowed = ALLOWED_COLLECTION_KEYS[collectionName];
  const filtered: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (allowed.has(k)) {
      filtered[k] = v;
    }
  }
  return filtered;
}

export function normalizeCloudDocPayload(params: {
  collection: SyncCollectionName;
  docId: string;
  userId: string;
  rawPayload: Record<string, unknown>;
  deviceId: string;
  cloudMeta?: CloudDocMeta;
  isDelete?: boolean;
  includeServerTimestamp?: boolean;
  forCleanSet?: boolean;
}): Record<string, unknown> {
  const { collection: col, docId, userId, deviceId, cloudMeta, isDelete } = params;
  const sanitized = stripUndefinedFields({ ...params.rawPayload });
  delete sanitized.lastSyncedRev;
  delete sanitized.ownerUid;
  delete sanitized.cloudSyncedAt;

  const fallbackIso = toStrictIsoTimestamp(
    sanitized.updatedAt ?? sanitized.createdAt ?? sanitized.markedAt,
    new Date().toISOString(),
  );
  const updatedAt = toStrictIsoTimestamp(sanitized.updatedAt, fallbackIso);

  const localRev =
    typeof sanitized.revision === 'number' && Number.isFinite(sanitized.revision)
      ? Math.max(1, Math.trunc(sanitized.revision))
      : 1;
  const cloudRev =
    typeof cloudMeta?.revision === 'number' && cloudMeta.revision >= 1
      ? Math.trunc(cloudMeta.revision)
      : 0;
  // Ensure monotonic integer revision >= resource.data.revision when updating existing docs.
  const revision = cloudRev > 0 ? Math.max(localRev, cloudRev + 1) : localRev;

  const resolvedDeviceId = clampString(sanitized.deviceId, 128, clampString(deviceId, 128, 'unknown-device'));

  if (col === 'settings') {
    return filterAllowedFields(col, {
      theme: sanitized.theme === 'dark' ? 'dark' : 'light',
      splitTheoryPractical: Boolean(sanitized.splitTheoryPractical),
      lowAttendanceAlerts: Boolean(sanitized.lowAttendanceAlerts),
      updatedAt,
      ownerUid: userId,
      deviceId: resolvedDeviceId,
      revision,
      ...(params.includeServerTimestamp !== false ? { cloudSyncedAt: serverTimestamp() } : {}),
    });
  }

  const createdAt = cloudMeta?.createdAt
    ? toStrictIsoTimestamp(cloudMeta.createdAt, fallbackIso)
    : toStrictIsoTimestamp(sanitized.createdAt ?? sanitized.markedAt ?? updatedAt, fallbackIso);

  if (col === 'profile') {
    const targetPctRaw =
      typeof sanitized.defaultTargetPercentage === 'number' &&
      Number.isFinite(sanitized.defaultTargetPercentage)
        ? sanitized.defaultTargetPercentage
        : 75;
    return filterAllowedFields(col, {
      id: clampString(sanitized.id, 128, clampString(userId, 128, 'profile')),
      ...(typeof sanitized.studentName === 'string'
        ? { studentName: clampString(sanitized.studentName, 120) }
        : {}),
      collegeName: clampString(sanitized.collegeName, 180, 'College'),
      department: clampString(sanitized.department, 120, 'Department'),
      semester: clampString(sanitized.semester, 64, '1'),
      division: clampString(sanitized.division, 32, 'A'),
      batch: clampString(sanitized.batch, 32, 'A1'),
      academicYear: clampString(sanitized.academicYear, 32, String(new Date().getFullYear())),
      defaultTargetPercentage: Math.min(100, Math.max(0, targetPctRaw)),
      onboardingCompleted: Boolean(sanitized.onboardingCompleted),
      createdAt,
      updatedAt,
      ownerUid: userId,
      deviceId: resolvedDeviceId,
      revision,
      ...(params.includeServerTimestamp !== false ? { cloudSyncedAt: serverTimestamp() } : {}),
    });
  }

  const deletedIso =
    isDelete || typeof sanitized.deletedAt === 'string'
      ? toStrictIsoTimestamp(sanitized.deletedAt, updatedAt)
      : undefined;
  const isDeletedDoc = Boolean(deletedIso);
  delete sanitized.deletedAt;

  if (col === 'semesters') {
    sanitized.name = clampString(sanitized.name, 120, isDeletedDoc ? '' : 'Semester');
    sanitized.startDate = sanitizeIsoDate(sanitized.startDate, updatedAt.slice(0, 10));
    sanitized.endDate = sanitizeIsoDate(sanitized.endDate, updatedAt.slice(0, 10));
    sanitized.isActive = Boolean(sanitized.isActive);
  } else if (col === 'subjects') {
    sanitized.semesterId = clampString(sanitized.semesterId, 128, isDeletedDoc ? '' : 'sem-default');
    sanitized.code = clampString(sanitized.code, 48, '');
    sanitized.name = clampString(sanitized.name, 180, isDeletedDoc ? '' : 'Subject');
    sanitized.color = clampString(sanitized.color, 32, '#285900');
    clampBoundedNumberField(sanitized, 'credits', 0, 50);
    clampBoundedNumberField(sanitized, 'targetPercentage', 0, 100);
    clampOptionalStringField(sanitized, 'instructor', 120);
  } else if (col === 'timetableSlots') {
    sanitized.semesterId = clampString(sanitized.semesterId, 128, isDeletedDoc ? '' : 'sem-default');
    sanitized.subjectId = clampString(sanitized.subjectId, 128, isDeletedDoc ? '' : 'sub-default');
    const dow =
      typeof sanitized.dayOfWeek === 'number' && Number.isFinite(sanitized.dayOfWeek)
        ? Math.min(6, Math.max(0, Math.trunc(sanitized.dayOfWeek)))
        : 1;
    sanitized.dayOfWeek = dow;
    sanitizeTimeField(sanitized, 'startTime', '09:00');
    sanitizeTimeField(sanitized, 'endTime', '10:00');
    clampOptionalStringField(sanitized, 'room', 80);
    clampOptionalStringField(sanitized, 'faculty', 120);
    clampOptionalStringField(sanitized, 'division', 32);
    clampOptionalStringField(sanitized, 'batch', 32);
    sanitizeOptionalEnumField(sanitized, 'slotType', ['lecture', 'lab', 'tutorial', 'activity']);
    if (sanitized.isVerified !== undefined && sanitized.isVerified !== null) {
      sanitized.isVerified = Boolean(sanitized.isVerified);
    }
    if (typeof sanitized.effectiveFrom === 'string' && STRICT_ISO_DATE_RE.test(sanitized.effectiveFrom.trim())) {
      sanitized.effectiveFrom = sanitized.effectiveFrom.trim();
    } else {
      delete sanitized.effectiveFrom;
    }
    if (typeof sanitized.effectiveTo === 'string' && STRICT_ISO_DATE_RE.test(sanitized.effectiveTo.trim())) {
      sanitized.effectiveTo = sanitized.effectiveTo.trim();
    } else {
      delete sanitized.effectiveTo;
    }
    if (typeof sanitized.timetableVersion === 'number' && Number.isFinite(sanitized.timetableVersion) && sanitized.timetableVersion >= 1) {
      sanitized.timetableVersion = Math.trunc(sanitized.timetableVersion);
    } else {
      delete sanitized.timetableVersion;
    }
  } else if (col === 'holidays') {
    sanitized.semesterId = clampString(sanitized.semesterId, 128, isDeletedDoc ? '' : 'sem-default');
    sanitized.date =
      isDeletedDoc && sanitized.date === ''
        ? ''
        : sanitizeIsoDate(sanitized.date, updatedAt.slice(0, 10));
    sanitized.title = clampString(sanitized.title, 160, isDeletedDoc ? '' : 'Holiday');
  } else if (col === 'exceptions') {
    sanitized.semesterId = clampString(sanitized.semesterId, 128, isDeletedDoc ? '' : 'sem-default');
    sanitized.date =
      isDeletedDoc && sanitized.date === ''
        ? ''
        : sanitizeIsoDate(sanitized.date, updatedAt.slice(0, 10));
    const excType = sanitized.type;
    sanitized.type =
      typeof excType === 'string' && ['cancelled', 'rescheduled', 'extra'].includes(excType)
        ? excType
        : 'cancelled';
    clampOptionalStringField(sanitized, 'slotId', 128);
    clampOptionalStringField(sanitized, 'subjectId', 128);
    sanitizeTimeField(sanitized, 'newStartTime');
    sanitizeTimeField(sanitized, 'newEndTime');
    clampOptionalStringField(sanitized, 'newRoom', 80);
    clampOptionalStringField(sanitized, 'newFaculty', 120);
    clampOptionalStringField(sanitized, 'division', 32);
    clampOptionalStringField(sanitized, 'batch', 32);
    clampOptionalStringField(sanitized, 'reason', 300);
    sanitizeOptionalEnumField(sanitized, 'slotType', ['lecture', 'lab', 'tutorial', 'activity']);
  } else if (col === 'attendanceRecords') {
    const [keyDate = '', ...keySlotParts] = docId.split('__');
    const keySlotId = keySlotParts.join('__');
    const hasCanonicalKey = STRICT_ISO_DATE_RE.test(keyDate) && keySlotId.length > 0;
    if (hasCanonicalKey) {
      sanitized.date = keyDate;
      sanitized.slotId = keySlotId;
    } else {
      if (cloudMeta?.date) sanitized.date = cloudMeta.date;
      if (cloudMeta?.slotId) sanitized.slotId = cloudMeta.slotId;
      sanitized.date = sanitizeIsoDate(
        sanitized.date ?? keyDate,
        sanitizeIsoDate(keyDate, updatedAt.slice(0, 10)),
      );
      sanitized.slotId = clampString(
        sanitized.slotId,
        128,
        clampString(keySlotId, 128, 'slot'),
      );
    }
    sanitized.id = clampString(sanitized.id, 160, clampString(docId, 160, 'att'));
    if ((!sanitized.semesterId || sanitized.semesterId === '') && cloudMeta?.semesterId) {
      sanitized.semesterId = cloudMeta.semesterId;
    }
    if ((!sanitized.subjectId || sanitized.subjectId === '') && cloudMeta?.subjectId) {
      sanitized.subjectId = cloudMeta.subjectId;
    }
    sanitized.semesterId = clampString(sanitized.semesterId, 128, isDeletedDoc ? '' : 'sem-default');
    sanitized.subjectId = clampString(sanitized.subjectId, 128, isDeletedDoc ? '' : 'sub-default');
    const st = sanitized.status;
    sanitized.status =
      typeof st === 'string' && ['PRESENT', 'ABSENT', 'CANCELLED', 'NOT_MARKED'].includes(st)
        ? st
        : 'NOT_MARKED';
    sanitizeTimeField(sanitized, 'startTime');
    sanitizeTimeField(sanitized, 'endTime');
    clampOptionalStringField(sanitized, 'subjectCode', 48);
    clampOptionalStringField(sanitized, 'subjectName', 180);
    clampOptionalStringField(sanitized, 'notes', 500);
    sanitizeOptionalEnumField(sanitized, 'slotType', ['lecture', 'lab', 'tutorial', 'activity']);
    sanitized.markedAt = toStrictIsoTimestamp(sanitized.markedAt, createdAt);
    if (typeof sanitized.serverUpdatedAt === 'string') {
      sanitized.serverUpdatedAt = toStrictIsoTimestamp(sanitized.serverUpdatedAt, updatedAt);
    } else {
      delete sanitized.serverUpdatedAt;
    }
    if (typeof sanitized.editCount === 'number' && Number.isFinite(sanitized.editCount)) {
      sanitized.editCount = Math.max(0, Math.trunc(sanitized.editCount));
    } else {
      delete sanitized.editCount;
    }
    const baseRev =
      typeof sanitized.baseRevision === 'number' && Number.isFinite(sanitized.baseRevision)
        ? Math.max(0, Math.trunc(sanitized.baseRevision))
        : localRev;
    sanitized.baseRevision = baseRev;
    sanitized.syncStatus = 'synced';
  }

  return filterAllowedFields(col, {
    ...sanitized,
    ...(col !== 'attendanceRecords' ? { id: clampString(docId, 128, 'doc') } : {}),
    createdAt,
    updatedAt,
    ownerUid: userId,
    deviceId: resolvedDeviceId,
    revision,
    ...(deletedIso
      ? { deletedAt: deletedIso }
      : params.forCleanSet
        ? {}
        : { deletedAt: deleteField() }),
    ...(params.includeServerTimestamp !== false ? { cloudSyncedAt: serverTimestamp() } : {}),
  });
}

function parseOutboxPayload(
  item: SyncOutboxItem,
  deviceId: string,
  userId: string,
  cloudMeta?: CloudDocMeta,
  forCleanSet = true,
): Record<string, unknown> {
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

  return normalizeCloudDocPayload({
    collection: item.collection,
    docId: item.docId,
    userId,
    rawPayload: {
      ...parsed,
      revision: typeof parsed.revision === 'number' ? parsed.revision : item.revision,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : now,
    },
    deviceId,
    cloudMeta,
    isDelete: item.operation === 'delete',
    includeServerTimestamp: item.collection !== 'attendanceRecords',
    forCleanSet,
  });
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
    let resolvedCreatedAt = wirePayload.createdAt;
    let resolvedDate = wirePayload.date;
    let resolvedSlotId = wirePayload.slotId;
    let resolvedSemesterId = wirePayload.semesterId;
    let resolvedSubjectId = wirePayload.subjectId;

    if (snap.exists()) {
      const cloud = snap.data() as AttendanceRecord;
      const cloudRev = typeof cloud.revision === 'number' ? Math.trunc(cloud.revision) : 1;
      if (typeof cloud.createdAt === 'string' && cloud.createdAt) {
        resolvedCreatedAt = cloud.createdAt;
      }
      if (typeof cloud.date === 'string' && cloud.date) {
        resolvedDate = cloud.date;
      }
      if (typeof cloud.slotId === 'string' && cloud.slotId) {
        resolvedSlotId = cloud.slotId;
      }
      if ((!resolvedSemesterId || resolvedSemesterId === '') && typeof cloud.semesterId === 'string') {
        resolvedSemesterId = cloud.semesterId;
      }
      if ((!resolvedSubjectId || resolvedSubjectId === '') && typeof cloud.subjectId === 'string') {
        resolvedSubjectId = cloud.subjectId;
      }

      if (!params.forceOverwrite) {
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
        } else if (cloudRev > effectiveRev) {
          effectiveRev = cloudRev;
        }
      } else {
        effectiveRev = Math.max(localRev, cloudRev + 1);
      }
    }

    const txnPayload = normalizeCloudDocPayload({
      collection: 'attendanceRecords',
      docId: params.recordKey,
      userId: params.userId,
      rawPayload: {
        ...wirePayload,
        createdAt: resolvedCreatedAt,
        date: resolvedDate,
        slotId: resolvedSlotId,
        semesterId: resolvedSemesterId,
        subjectId: resolvedSubjectId,
        revision: effectiveRev,
        baseRevision: effectiveRev,
      },
      deviceId:
        typeof wirePayload.deviceId === 'string' && wirePayload.deviceId
          ? wirePayload.deviceId
          : params.localDeviceId,
      includeServerTimestamp: true,
      forCleanSet: true,
    });
    txnPayload.revision = effectiveRev;
    txnPayload.baseRevision = effectiveRev;

    validateNormalizedCloudPayload({
      collection: 'attendanceRecords',
      docId: params.recordKey,
      userId: params.userId,
      payload: txnPayload,
      forCleanSet: true,
    });

    txn.set(ref, txnPayload);
  });

  lastLocalCloudWriteAtMs = Date.now();
  return effectiveRev;
}

function formatDocPathForError(
  userId: string,
  collectionName: SyncCollectionName,
  docId: string,
): string {
  if (collectionName === 'profile') return `users/${userId}/meta/profile`;
  if (collectionName === 'settings') return `users/${userId}/meta/settings`;
  return `users/${userId}/${collectionName}/${docId}`;
}

async function ensureAuthenticatedOwner(
  userId: string,
  forceRefreshToken = false,
): Promise<void> {
  const auth = getFirebaseAuth();
  if (auth && typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const currentUser = auth?.currentUser;
  if (!currentUser || currentUser.uid !== userId) {
    throw new SyncAuthRequiredError(
      'Please sign in again before syncing with Cloud Sync.',
    );
  }
  if (typeof currentUser.getIdToken === 'function') {
    try {
      await currentUser.getIdToken(forceRefreshToken);
    } catch (err) {
      const classified = classifyFirestoreSyncError(err);
      if (classified.kind === 'auth') {
        throw new SyncAuthRequiredError(classified.message);
      }
      throw new SyncAuthRequiredError(
        'Your Cloud Sync session expired. Please sign in again; local data remains safe.',
      );
    }
  }
}

function enrichSyncErrorWithPath(
  userId: string,
  collectionName: SyncCollectionName,
  docId: string,
  classified: { kind: 'transient' | 'auth' | 'permanent'; message: string },
): string {
  if (classified.kind !== 'permanent') return classified.message;
  const path = formatDocPathForError(userId, collectionName, docId);
  return `${classified.message} [${path}]`;
}

interface BatchWriteEntry {
  collection: SyncCollectionName;
  docId: string;
  data: Record<string, unknown>;
  outboxRef?: OutboxCommitRef;
  attempts: number;
  failureEntry?: {
    collection: SyncCollectionName;
    docId: string;
    operation: 'upsert' | 'delete';
    payload: Record<string, unknown>;
    clientUpdatedAt: string;
    revision: number;
  };
}

async function commitDocChunkWithIsolation(params: {
  db: Firestore;
  userId: string;
  entries: readonly BatchWriteEntry[];
  mode: 'outbox' | 'reconcile';
  extraCompleteRefs?: readonly OutboxCommitRef[];
}): Promise<{ pushedCount: number; firstErrorMessage: string | null }> {
  const { db, userId, entries, mode, extraCompleteRefs = [] } = params;
  if (entries.length === 0) {
    if (extraCompleteRefs.length > 0) {
      await markOutboxItemsCompleted(userId, extraCompleteRefs);
    }
    return { pushedCount: 0, firstErrorMessage: null };
  }

  const recordFailures = async (
    failedEntries: readonly BatchWriteEntry[],
    errorMessage: string,
    permanent: boolean,
  ) => {
    const maxAttemptsSeen = failedEntries.reduce(
      (m, e) => Math.max(m, e.attempts),
      0,
    );
    const backoffMs = computeBackoffDelayMs(maxAttemptsSeen + 1);
    const nextRetryAt = permanent
      ? null
      : new Date(Date.now() + backoffMs).toISOString();

    if (mode === 'outbox') {
      const refsToFail = failedEntries
        .map((e) => e.outboxRef)
        .filter((r): r is OutboxCommitRef => Boolean(r));
      await recordOutboxRetryFailure(userId, refsToFail, {
        errorMessage,
        permanent,
        nextRetryAt,
      });
    } else {
      const upsertList = failedEntries
        .map((e) => e.failureEntry)
        .filter((f): f is NonNullable<BatchWriteEntry['failureEntry']> => Boolean(f));
      await upsertOutboxFailures(userId, upsertList, {
        errorMessage,
        permanent,
        nextRetryAt,
      });
    }
  };

  try {
    const batch = writeBatch(db);
    for (const entry of entries) {
      validateNormalizedCloudPayload({
        collection: entry.collection,
        docId: entry.docId,
        userId,
        payload: entry.data,
        forCleanSet: true,
      });
      const ref = resolveDocRef(db, userId, entry.collection, entry.docId);
      batch.set(ref, entry.data);
    }
    await batch.commit();
    lastLocalCloudWriteAtMs = Date.now();
    const refsToComplete = [
      ...extraCompleteRefs,
      ...entries
        .map((e) => e.outboxRef)
        .filter((r): r is OutboxCommitRef => Boolean(r)),
    ];
    if (refsToComplete.length > 0) {
      await markOutboxItemsCompleted(userId, refsToComplete);
    }
    return { pushedCount: entries.length, firstErrorMessage: null };
  } catch (initialBatchErr) {
    let batchErr: unknown = initialBatchErr;
    let batchClassified = classifyFirestoreSyncError(batchErr, { operation: 'write' });
    if (batchClassified.kind === 'auth') {
      await recordFailures(entries, batchClassified.message, false);
      throw new SyncAuthRequiredError(batchClassified.message);
    }

    // On permission-denied, force-refresh the Firebase ID token once and retry the batch
    // so an expired/stale token never falsely poisons the outbox.
    if (isPermissionDeniedError(batchErr)) {
      await ensureAuthenticatedOwner(userId, true);
      try {
        const retryBatch = writeBatch(db);
        for (const entry of entries) {
          const ref = resolveDocRef(db, userId, entry.collection, entry.docId);
          retryBatch.set(ref, entry.data);
        }
        await retryBatch.commit();
        lastLocalCloudWriteAtMs = Date.now();
        const refsToComplete = [
          ...extraCompleteRefs,
          ...entries
            .map((e) => e.outboxRef)
            .filter((r): r is OutboxCommitRef => Boolean(r)),
        ];
        if (refsToComplete.length > 0) {
          await markOutboxItemsCompleted(userId, refsToComplete);
        }
        return { pushedCount: entries.length, firstErrorMessage: null };
      } catch (retryErr) {
        batchErr = retryErr;
        batchClassified = classifyFirestoreSyncError(retryErr, { operation: 'write' });
        if (batchClassified.kind === 'auth') {
          await recordFailures(entries, batchClassified.message, false);
          throw new SyncAuthRequiredError(batchClassified.message);
        }
      }
    }

    // Isolate failures per document so one rejected doc never poisons all others in the batch.
    if (entries.length > 1 && batchClassified.kind === 'permanent') {
      let pushedCount = 0;
      let firstErrorMessage: string | null = null;
      const completedRefs: OutboxCommitRef[] = [...extraCompleteRefs];

      for (const entry of entries) {
        const ref = resolveDocRef(db, userId, entry.collection, entry.docId);
        try {
          validateNormalizedCloudPayload({
            collection: entry.collection,
            docId: entry.docId,
            userId,
            payload: entry.data,
            forCleanSet: true,
          });
          await setDoc(ref, entry.data);
          lastLocalCloudWriteAtMs = Date.now();
          pushedCount += 1;
          if (entry.outboxRef) {
            completedRefs.push(entry.outboxRef);
          }
        } catch (itemErr) {
          const itemClassified = classifyFirestoreSyncError(itemErr);
          if (itemClassified.kind === 'auth') {
            throw new SyncAuthRequiredError(itemClassified.message);
          }
          const detailedMsg = enrichSyncErrorWithPath(
            userId,
            entry.collection,
            entry.docId,
            itemClassified,
          );
          if (!firstErrorMessage) {
            firstErrorMessage = detailedMsg;
          }
          await recordFailures(
            [entry],
            detailedMsg,
            itemClassified.kind === 'permanent',
          );
        }
      }

      if (completedRefs.length > 0) {
        await markOutboxItemsCompleted(userId, completedRefs);
      }
      return { pushedCount, firstErrorMessage };
    }

    const first = entries[0]!;
    const detailedMsg = enrichSyncErrorWithPath(
      userId,
      first.collection,
      first.docId,
      batchClassified,
    );
    await recordFailures(
      entries,
      detailedMsg,
      batchClassified.kind === 'permanent',
    );
    return { pushedCount: 0, firstErrorMessage: detailedMsg };
  }
}

export async function flushOutboxToFirestore(
  userId: string,
  options: { includeExhausted?: boolean } = {},
): Promise<number> {
  await ensureAuthenticatedOwner(userId);
  const db = getFirebaseFirestore();
  if (!db) {
    throw new Error('Cloud sync is not configured.');
  }

  const nowISO = new Date().toISOString();
  const readyItems = await loadReadyOutboxItems(userId, nowISO);
  const items = options.includeExhausted
    ? readyItems
    : readyItems.filter((item) => item.attempts < MAX_OUTBOX_AUTO_ATTEMPTS);

  if (items.length === 0) return 0;

  const deviceId = await getInstallDeviceId();
  let pushed = 0;
  let firstBatchOrItemError: string | null = null;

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

    try {
      const existingSnaps = await Promise.all(
        chunk.map((item) => getDoc(resolveDocRef(db, userId, item.collection, item.docId))),
      );
      const writeEntries: BatchWriteEntry[] = [];
      const skippedNewerCloudRefs: OutboxCommitRef[] = [];

      for (let idx = 0; idx < chunk.length; idx++) {
        const item = chunk[idx];
        const snap = existingSnaps[idx];
        const itemRef = refs[idx];
        if (snap?.exists()) {
          const rawCloud = snap.data() as Record<string, unknown>;
          const cloudUpdatedAt =
            typeof rawCloud.updatedAt === 'string' ? rawCloud.updatedAt : undefined;
          // Prevent stale queued writes from overwriting strictly newer cloud data.
          if (cloudUpdatedAt && compareIsoTimestamps(cloudUpdatedAt, item.clientUpdatedAt) > 0) {
            skippedNewerCloudRefs.push(itemRef);
            continue;
          }
          const cloudMeta = extractCloudDocMeta(rawCloud);
          const data = parseOutboxPayload(item, deviceId, userId, cloudMeta, true);
          writeEntries.push({
            collection: item.collection,
            docId: item.docId,
            data,
            outboxRef: itemRef,
            attempts: item.attempts,
          });
        } else {
          const data = parseOutboxPayload(item, deviceId, userId, undefined, true);
          writeEntries.push({
            collection: item.collection,
            docId: item.docId,
            data,
            outboxRef: itemRef,
            attempts: item.attempts,
          });
        }
      }

      const batchRes = await commitDocChunkWithIsolation({
        db,
        userId,
        entries: writeEntries,
        mode: 'outbox',
        extraCompleteRefs: skippedNewerCloudRefs,
      });
      pushed += batchRes.pushedCount;
      if (batchRes.firstErrorMessage && !firstBatchOrItemError) {
        firstBatchOrItemError = batchRes.firstErrorMessage;
      }
    } catch (err) {
      if (err instanceof SyncAuthRequiredError) {
        throw err;
      }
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
      if (!firstBatchOrItemError) {
        firstBatchOrItemError = classified.message;
      }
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
    const payload = parseOutboxPayload(item, deviceId, userId, undefined, true);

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
      if (classified.kind === 'permanent') {
        await ensureAuthenticatedOwner(userId, true);
      }
      const detailedMsg = enrichSyncErrorWithPath(
        userId,
        item.collection,
        item.docId,
        classified,
      );
      const backoffMs = computeBackoffDelayMs(item.attempts + 1);
      const nextRetryAt =
        classified.kind === 'permanent'
          ? null
          : new Date(Date.now() + backoffMs).toISOString();

      await recordOutboxRetryFailure(userId, [ref], {
        errorMessage: detailedMsg,
        permanent: classified.kind === 'permanent',
        nextRetryAt,
      });

      if (classified.kind === 'auth') {
        throw new SyncAuthRequiredError(classified.message);
      }
      if (!firstBatchOrItemError) {
        firstBatchOrItemError = detailedMsg;
      }
    }
  }

  if (firstBatchOrItemError) {
    throw new Error(firstBatchOrItemError);
  }

  return pushed;
}

function stripTransportFields<T>(raw: Record<string, unknown>): T {
  const {
    ownerUid: _ownerUid,
    cloudSyncedAt: _cloudSyncedAt,
    deletedAt,
    ...rest
  } = raw;
  if (deletedAt === null || deletedAt === undefined) {
    return rest as T;
  }
  return { ...rest, deletedAt } as T;
}

function stripDomainSyncMeta<T>(raw: Record<string, unknown>): T {
  const {
    deviceId: _deviceId,
    revision: _revision,
    ...withoutRev
  } = stripTransportFields<Record<string, unknown>>(raw);
  return withoutRev as T;
}

function extractDocs<T>(
  docs: readonly { id: string; data: () => DocumentData }[],
  collectionName: SyncCollectionName,
  cloudMetaMap: Map<string, CloudDocMeta>,
  keepRevisionMeta = false,
): T[] {
  return docs.map((d) => {
    const raw = d.data() as Record<string, unknown>;
    const docKey =
      collectionName === 'attendanceRecords' &&
      typeof raw.date === 'string' &&
      typeof raw.slotId === 'string'
        ? `${raw.date}__${raw.slotId}`
        : d.id;
    cloudMetaMap.set(cloudMetaKey(collectionName, docKey), extractCloudDocMeta(raw));
    return keepRevisionMeta
      ? stripTransportFields<T>(raw)
      : stripDomainSyncMeta<T>(raw);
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

export function computeDeltaCursorISO(lastSyncedAt: string | null): string | null {
  if (!lastSyncedAt) return null;
  const ms = Date.parse(lastSyncedAt);
  if (Number.isNaN(ms)) return null;
  return new Date(Math.max(0, ms - DELTA_SYNC_LOOKBACK_MS)).toISOString();
}

async function fetchRemoteSnapshot(
  db: Firestore,
  userId: string,
  localBaseline: AppPersistedState,
  lastSyncedAt: string | null,
): Promise<{ snapshot: RemoteCloudSnapshot; cloudMetaMap: Map<string, CloudDocMeta> }> {
  const cloudMetaMap = new Map<string, CloudDocMeta>();
  const deltaCursorISO = computeDeltaCursorISO(lastSyncedAt);

  const fetchCollection = async <T>(
    name: SyncCollectionName,
    keepRevisionMeta = false,
  ): Promise<T[]> => {
    const colRef = collection(db, 'users', userId, name);
    if (!deltaCursorISO) {
      const snap = await getDocs(colRef);
      return extractDocs<T>(snap.docs, name, cloudMetaMap, keepRevisionMeta);
    }
    const deltaQ = query(colRef, where('updatedAt', '>', deltaCursorISO));
    const snap = await getDocs(deltaQ);
    return extractDocs<T>(snap.docs, name, cloudMetaMap, keepRevisionMeta);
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
    fetchCollection<Semester>('semesters', true),
    fetchCollection<Subject>('subjects', true),
    fetchCollection<TimetableSlot>('timetableSlots', true),
    fetchCollection<AttendanceRecord>('attendanceRecords', true),
    fetchCollection<AcademicHoliday>('holidays', true),
    fetchCollection<TimetableException>('exceptions', true),
  ]);

  let remoteProfile: StudentProfile | null = null;
  if (profileSnap.exists()) {
    const rawProfile = profileSnap.data() as Record<string, unknown>;
    cloudMetaMap.set(cloudMetaKey('profile', 'profile'), extractCloudDocMeta(rawProfile));
    remoteProfile = stripTransportFields<StudentProfile>(rawProfile);
  }

  let remoteSettings: AppSettings | null = null;
  if (settingsSnap.exists()) {
    const rawSettings = settingsSnap.data() as Record<string, unknown>;
    cloudMetaMap.set(cloudMetaKey('settings', 'settings'), extractCloudDocMeta(rawSettings));
    remoteSettings = stripTransportFields<AppSettings>(rawSettings);
  }

  const snapshot: RemoteCloudSnapshot = !lastSyncedAt
    ? {
        profile: remoteProfile,
        settings: remoteSettings,
        semesters: semestersDelta,
        subjects: subjectsDelta,
        slots: slotsDelta,
        attendanceRecords: attendanceDelta,
        holidays: holidaysDelta,
        exceptions: exceptionsDelta,
      }
    : {
        profile: remoteProfile ?? localBaseline.profile,
        settings: remoteSettings ?? localBaseline.settings,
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

  return { snapshot, cloudMetaMap };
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
  cloudMetaMap: Map<string, CloudDocMeta>,
  outboxByKey: ReadonlyMap<string, SyncOutboxItem>,
  includeExhausted = false,
): Promise<{
  pushedCount: number;
  transactionConflicts: RecordConflictItem[];
  skippedPermanentError?: string;
}> {
  if (items.length === 0) return { pushedCount: 0, transactionConflicts: [] };

  const nowISO = new Date().toISOString();
  let skippedPermanentError: string | undefined;
  const runnableItems = items.filter((item) => {
    const existing = outboxByKey.get(`${item.collection}:${item.docId}`);
    if (!existing || includeExhausted) return true;
    if (
      existing.status === 'failed_permanent' ||
      existing.attempts >= MAX_OUTBOX_AUTO_ATTEMPTS
    ) {
      skippedPermanentError =
        skippedPermanentError ??
        existing.lastError ??
        'Cloud rejected write (permission-denied). Check your sign-in session and account permissions; local data remains safe.';
      return false;
    }
    if (existing.nextRetryAt && existing.nextRetryAt > nowISO) {
      return false;
    }
    return true;
  });

  if (runnableItems.length === 0) {
    return { pushedCount: 0, transactionConflicts: [], skippedPermanentError };
  }

  let total = 0;
  const transactionConflicts: RecordConflictItem[] = [];
  const attItems = runnableItems.filter((item) => item.collection === 'attendanceRecords');
  const batchItems = runnableItems.filter((item) => item.collection !== 'attendanceRecords');

  const toOutboxFailureEntry = (item: PendingPushItem) => ({
    collection: item.collection,
    docId: item.docId,
    operation: (typeof item.payload.deletedAt === 'string' ? 'delete' : 'upsert') as
      | 'upsert'
      | 'delete',
    payload: item.payload,
    clientUpdatedAt:
      typeof item.payload.updatedAt === 'string' ? item.payload.updatedAt : nowISO,
    revision:
      typeof item.payload.revision === 'number' && Number.isFinite(item.payload.revision)
        ? Math.max(1, Math.trunc(item.payload.revision))
        : 1,
  });

  const missingMetaItems = batchItems.filter(
    (item) => !cloudMetaMap.has(cloudMetaKey(item.collection, item.docId)),
  );
  if (missingMetaItems.length > 0) {
    const fetchedSnaps = await Promise.all(
      missingMetaItems.map((item) =>
        getDoc(resolveDocRef(db, userId, item.collection, item.docId)),
      ),
    );
    for (let idx = 0; idx < missingMetaItems.length; idx++) {
      const item = missingMetaItems[idx];
      const snap = fetchedSnaps[idx];
      if (snap?.exists()) {
        cloudMetaMap.set(
          cloudMetaKey(item.collection, item.docId),
          extractCloudDocMeta(snap.data() as Record<string, unknown>),
        );
      }
    }
  }

  let firstReconcileError: string | null = null;

  for (let i = 0; i < batchItems.length; i += BATCH_LIMIT) {
    const chunk = batchItems.slice(i, i + BATCH_LIMIT);
    const writeEntries: BatchWriteEntry[] = chunk.map((item) => {
      const cloudMeta = cloudMetaMap.get(cloudMetaKey(item.collection, item.docId));
      const existing = outboxByKey.get(`${item.collection}:${item.docId}`);
      const wirePayload = normalizeCloudDocPayload({
        collection: item.collection,
        docId: item.docId,
        userId,
        rawPayload: item.payload,
        deviceId,
        cloudMeta,
        isDelete: typeof item.payload.deletedAt === 'string',
        includeServerTimestamp: true,
        forCleanSet: true,
      });
      return {
        collection: item.collection,
        docId: item.docId,
        data: wirePayload,
        outboxRef: existing
          ? {
              opId: existing.opId,
              clientUpdatedAt: existing.clientUpdatedAt,
              revision: existing.revision,
              collection: existing.collection,
              docId: existing.docId,
            }
          : undefined,
        attempts: existing?.attempts ?? 0,
        failureEntry: toOutboxFailureEntry(item),
      };
    });

    const res = await commitDocChunkWithIsolation({
      db,
      userId,
      entries: writeEntries,
      mode: 'reconcile',
    });
    total += res.pushedCount;
    if (res.firstErrorMessage && !firstReconcileError) {
      firstReconcileError = res.firstErrorMessage;
    }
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
      ...(typeof sanitized.deletedAt === 'string'
        ? { deletedAt: sanitized.deletedAt }
        : {}),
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
      const existingAttOutbox = outboxByKey.get(`${item.collection}:${item.docId}`);
      if (existingAttOutbox) {
        await markOutboxItemsCompleted(userId, [
          {
            opId: existingAttOutbox.opId,
            clientUpdatedAt: existingAttOutbox.clientUpdatedAt,
            revision: existingAttOutbox.revision,
            collection: existingAttOutbox.collection,
            docId: existingAttOutbox.docId,
          },
        ]);
      }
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
      const classified = classifyFirestoreSyncError(err);
      if (classified.kind === 'auth') {
        throw new SyncAuthRequiredError(classified.message);
      }
      if (classified.kind === 'permanent') {
        await ensureAuthenticatedOwner(userId, true);
      }
      const detailedMsg = enrichSyncErrorWithPath(
        userId,
        item.collection,
        item.docId,
        classified,
      );
      const prev = outboxByKey.get(`${item.collection}:${item.docId}`);
      const backoffMs = computeBackoffDelayMs((prev?.attempts ?? 0) + 1);
      await upsertOutboxFailures(
        userId,
        [toOutboxFailureEntry(item)],
        {
          errorMessage: detailedMsg,
          permanent: classified.kind === 'permanent',
          nextRetryAt:
            classified.kind === 'permanent'
              ? null
              : new Date(Date.now() + backoffMs).toISOString(),
        },
      );
      if (!firstReconcileError) {
        firstReconcileError = detailedMsg;
      }
    }
  }

  return {
    pushedCount: total,
    transactionConflicts,
    skippedPermanentError: firstReconcileError ?? skippedPermanentError,
  };
}

async function runFullSyncInternal(
  userId: string,
  options: {
    forceFullPull?: boolean;
    includeExhausted?: boolean;
    forceRefreshToken?: boolean;
  } = {},
): Promise<SyncRunResult> {
  await ensureAuthenticatedOwner(userId, Boolean(options.forceRefreshToken));
  const db = getFirebaseFirestore();
  if (!db) {
    throw new Error('Cloud sync is not configured.');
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
  let cloudMetaMap: Map<string, CloudDocMeta>;
  try {
    const fetched = await fetchRemoteSnapshot(db, userId, local, lastSyncedAt);
    remote = fetched.snapshot;
    cloudMetaMap = fetched.cloudMetaMap;
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      await ensureAuthenticatedOwner(userId, true);
      try {
        const retried = await fetchRemoteSnapshot(db, userId, local, lastSyncedAt);
        remote = retried.snapshot;
        cloudMetaMap = retried.cloudMetaMap;
      } catch (retryErr) {
        const classified = classifyFirestoreSyncError(retryErr, { operation: 'read' });
        if (classified.kind === 'auth') {
          throw new SyncAuthRequiredError(classified.message);
        }
        throw new Error(classified.message);
      }
    } else {
      const classified = classifyFirestoreSyncError(err, { operation: 'read' });
      if (classified.kind === 'auth') {
        throw new SyncAuthRequiredError(classified.message);
      }
      throw new Error(classified.message);
    }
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

  const outboxByKey = new Map(
    pendingOutbox.map((item) => [`${item.collection}:${item.docId}`, item]),
  );

  let pushedDirty = 0;
  let txnConflicts: RecordConflictItem[] = [];
  activeCloudWritesCount += 1;
  try {
    const pushRes = await pushDirtyReconciledItems(
      db,
      userId,
      dirtyItems,
      deviceId,
      cloudMetaMap,
      outboxByKey,
      options.includeExhausted,
    );
    pushedDirty = pushRes.pushedCount;
    txnConflicts = pushRes.transactionConflicts;
    if (pushRes.skippedPermanentError) {
      throw new Error(pushRes.skippedPermanentError);
    }
  } catch (err) {
    const classified = classifyFirestoreSyncError(err);
    if (classified.kind === 'auth') {
      throw new SyncAuthRequiredError(classified.message);
    }
    throw new Error(classified.message);
  } finally {
    activeCloudWritesCount = Math.max(0, activeCloudWritesCount - 1);
    if (dirtyItems.length > 0) {
      lastLocalCloudWriteAtMs = Date.now();
    }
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
  console.info('[CloudSync] Sync completed:', {
    userId,
    pushedCount: pushedOutbox + pushedDirty,
    conflictsResolved: reconciled.conflictsResolved,
    syncedAt,
  });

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
  await ensureAuthenticatedOwner(userId);
  const db = getFirebaseFirestore();
  if (!db) {
    throw new Error('Cloud sync is not configured.');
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
    ...(typeof resolved.deletedAt === 'string'
      ? { deletedAt: resolved.deletedAt }
      : {}),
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
  options: {
    forceFullPull?: boolean;
    includeExhausted?: boolean;
    forceRefreshToken?: boolean;
  } = {},
): Promise<SyncRunResult> {
  if (activeSyncPromise) {
    if (
      activeSyncUserId === userId &&
      !options.forceFullPull &&
      !options.includeExhausted &&
      !options.forceRefreshToken
    ) {
      return activeSyncPromise;
    }
    await activeSyncPromise.catch(() => {});
  }
  activeSyncUserId = userId;
  activeSyncPromise = runFullSyncInternal(userId, options).finally(() => {
    if (activeSyncUserId === userId) {
      activeSyncPromise = null;
      activeSyncUserId = null;
    }
  });
  return activeSyncPromise;
}

/**
 * Deletes every cloud document owned by `userId` under `/users/{userId}` before
 * Firebase Auth user deletion. Preserves strict owner check via ensureAuthenticatedOwner.
 */
export async function deleteAllUserCloudData(userId: string): Promise<number> {
  const db = getFirebaseFirestore();
  if (!db) {
    throw new Error('Cloud sync is not configured.');
  }
  await ensureAuthenticatedOwner(userId, true);

  const collectionNames = [
    'semesters',
    'subjects',
    'timetableSlots',
    'attendanceRecords',
    'holidays',
    'exceptions',
    'devices',
  ] as const;

  let deletedCount = 0;
  activeCloudWritesCount += 1;
  try {
    const snapshots = await Promise.all(
      collectionNames.map((name) => getDocs(collection(db, 'users', userId, name))),
    );
    const refs = [
      doc(db, 'users', userId, 'meta', 'profile'),
      doc(db, 'users', userId, 'meta', 'settings'),
      ...snapshots.flatMap((snap) => snap.docs.map((d) => d.ref)),
    ];
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const chunk = refs.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
      deletedCount += chunk.length;
    }
    lastLocalCloudWriteAtMs = Date.now();
    return deletedCount;
  } catch (err) {
    const classified = classifyFirestoreSyncError(err);
    if (classified.kind === 'auth') {
      throw new SyncAuthRequiredError(classified.message);
    }
    throw new Error(classified.message);
  } finally {
    activeCloudWritesCount = Math.max(0, activeCloudWritesCount - 1);
  }
}

export type WatchedCloudListenerSpec =
  | { kind: 'doc'; key: string; path: string; collection: 'meta'; docId: 'profile' | 'settings' }
  | {
      kind: 'collection';
      key: string;
      path: string;
      collection: 'semesters' | 'subjects' | 'timetableSlots' | 'attendanceRecords' | 'holidays' | 'exceptions';
    };

export function getWatchedCloudListenerSpecs(userId: string): WatchedCloudListenerSpec[] {
  return [
    {
      kind: 'doc',
      key: 'meta/profile',
      path: `users/${userId}/meta/profile`,
      collection: 'meta',
      docId: 'profile',
    },
    {
      kind: 'doc',
      key: 'meta/settings',
      path: `users/${userId}/meta/settings`,
      collection: 'meta',
      docId: 'settings',
    },
    {
      kind: 'collection',
      key: 'semesters',
      path: `users/${userId}/semesters`,
      collection: 'semesters',
    },
    {
      kind: 'collection',
      key: 'subjects',
      path: `users/${userId}/subjects`,
      collection: 'subjects',
    },
    {
      kind: 'collection',
      key: 'timetableSlots',
      path: `users/${userId}/timetableSlots`,
      collection: 'timetableSlots',
    },
    {
      kind: 'collection',
      key: 'attendanceRecords',
      path: `users/${userId}/attendanceRecords`,
      collection: 'attendanceRecords',
    },
    {
      kind: 'collection',
      key: 'holidays',
      path: `users/${userId}/holidays`,
      collection: 'holidays',
    },
    {
      kind: 'collection',
      key: 'exceptions',
      path: `users/${userId}/exceptions`,
      collection: 'exceptions',
    },
  ];
}

/**
 * Listens for recent remote Cloud Firestore updates on the authenticated user's path
 * using direct document listeners for meta/profile & meta/settings and updatedAt delta
 * queries for subcollections (matching firestore.rules without opening wildcard collection queries).
 */
export function subscribeToUserCloudUpdates(
  userId: string,
  onRemoteSignal: () => void,
  onListenerError?: (classified: {
    kind: 'transient' | 'auth' | 'permanent';
    message: string;
    code?: string;
  }) => void,
): Unsubscribe {
  const db = getFirebaseFirestore();
  if (!db) return () => {};

  let timer: ReturnType<typeof setTimeout> | null = null;
  const settledKeys = new Set<string>();
  const listenSinceISO = new Date(Date.now() - DELTA_SYNC_LOOKBACK_MS).toISOString();

  const handleSnapshot = (key: string, fromCache: boolean, hasPendingWrites: boolean, hasChanges: boolean) => {
    if (!settledKeys.has(key)) {
      settledKeys.add(key);
      return;
    }
    if (hasPendingWrites || fromCache) return;
    if (activeSyncPromise !== null || activeCloudWritesCount > 0) return;
    if (Date.now() - lastLocalCloudWriteAtMs < LOCAL_ECHO_SUPPRESSION_MS) return;
    if (!hasChanges) return;

    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (activeSyncPromise !== null || activeCloudWritesCount > 0) return;
      if (Date.now() - lastLocalCloudWriteAtMs < LOCAL_ECHO_SUPPRESSION_MS) return;
      onRemoteSignal();
    }, 800);
  };

  const makeErrorHandler = (targetPath: string) => (err: unknown) => {
    const classified = classifyFirestoreSyncError(err, { operation: 'listen' });
    console.warn('[FirestoreListener] Error:', {
      userId,
      path: targetPath,
      kind: classified.kind,
      code: classified.code ?? 'unknown',
    });
    if (classified.kind === 'transient') {
      return;
    }
    onListenerError?.({
      ...classified,
      message: `${classified.message} [${targetPath}]`,
    });
  };

  const specs = getWatchedCloudListenerSpecs(userId);
  const unsubs: Unsubscribe[] = specs.map((spec) => {
    if (spec.kind === 'doc') {
      return onSnapshot(
        doc(db, 'users', userId, 'meta', spec.docId),
        (snap) => {
          handleSnapshot(
            spec.key,
            Boolean(snap.metadata?.fromCache),
            Boolean(snap.metadata?.hasPendingWrites),
            snap.exists(),
          );
        },
        makeErrorHandler(spec.path),
      );
    }
    return onSnapshot(
      query(collection(db, 'users', userId, spec.collection), where('updatedAt', '>', listenSinceISO)),
      (snap) => {
        const changes = typeof snap.docChanges === 'function' ? snap.docChanges().length > 0 : true;
        handleSnapshot(
          spec.key,
          Boolean(snap.metadata?.fromCache),
          Boolean(snap.metadata?.hasPendingWrites),
          changes,
        );
      },
      makeErrorHandler(spec.path),
    );
  });

  return () => {
    if (timer) clearTimeout(timer);
    for (const unsub of unsubs) {
      unsub();
    }
  };
}
