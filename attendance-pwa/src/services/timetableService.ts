import { ACTIVE_PROFILE_ID, DEFAULT_ATTENDANCE_TARGET } from '@/constants';
import { db, ensureDatabaseInitialized } from '@/database';
import type {
  DayOfWeek,
  DetectedSessionType,
  ParsedTimetableRecord,
  Semester,
  Subject,
  TimetableSlot,
} from '@/types';
import { validateTimetableRecords, type TimetableValidationReport } from '@/utils';

const SUBJECT_PALETTE = [
  '#4f46e5',
  '#2563eb',
  '#059669',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0891b2',
] as const;

export class TimetableVerificationError extends Error {
  readonly report: TimetableValidationReport;

  constructor(
    report: TimetableValidationReport,
    message = 'Resolve all validation errors, duplicates, and overlaps before confirming.',
  ) {
    super(message);
    this.name = 'TimetableVerificationError';
    this.report = report;
  }
}

export interface ActiveTimetableData {
  semester: Semester | null;
  subjects: Subject[];
  slots: TimetableSlot[];
}

function mapSessionTypeToSlotType(
  sessionType: DetectedSessionType,
): 'lecture' | 'lab' | 'tutorial' {
  if (sessionType === 'practical') return 'lab';
  if (sessionType === 'tutorial') return 'tutorial';
  return 'lecture';
}

function buildSubjectSlug(code: string | null, name: string | null): string {
  const base = (code?.trim() || name?.trim() || 'subject')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'subject';
}

export async function getActiveTimetable(): Promise<ActiveTimetableData> {
  await ensureDatabaseInitialized();

  const semesters = await db.semesters.toArray();
  const activeSemester = semesters.find((s) => s.isActive) ?? semesters[0] ?? null;

  if (!activeSemester) {
    return { semester: null, subjects: [], slots: [] };
  }

  const [subjects, rawSlots] = await Promise.all([
    db.subjects.where('semesterId').equals(activeSemester.id).toArray(),
    db.timetableSlots.where('semesterId').equals(activeSemester.id).toArray(),
  ]);

  // Enforce: only verified records are surfaced as the active timetable.
  const verifiedSlots = rawSlots
    .filter((slot) => slot.isVerified === true)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  return {
    semester: activeSemester,
    subjects,
    slots: verifiedSlots,
  };
}

export async function confirmVerifiedTimetable(params: {
  draftId?: string;
  records: readonly ParsedTimetableRecord[];
}): Promise<ActiveTimetableData> {
  const report = validateTimetableRecords(params.records);
  if (!report.canConfirm) {
    throw new TimetableVerificationError(report);
  }

  await ensureDatabaseInitialized();

  return db.transaction(
    'rw',
    [db.profiles, db.semesters, db.subjects, db.timetableSlots, db.aiImportJobs],
    async () => {
      const now = new Date().toISOString();
      const profile =
        (await db.profiles.get(ACTIVE_PROFILE_ID)) ?? (await db.profiles.toCollection().first());

      const semesters = await db.semesters.toArray();
      let activeSemester = semesters.find((s) => s.isActive) ?? semesters[0] ?? null;

      if (!activeSemester) {
        const yearPrefix = profile?.academicYear.slice(0, 4) || String(new Date().getFullYear());
        activeSemester = {
          id: 'active-semester',
          name: profile ? `${profile.semester} • ${profile.academicYear}` : 'Active Semester',
          startDate: `${yearPrefix}-08-01`,
          endDate: `${yearPrefix}-12-20`,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        };
        await db.semesters.put(activeSemester);
      }

      const existingSubjects = await db.subjects
        .where('semesterId')
        .equals(activeSemester.id)
        .toArray();
      const subjectBySlug = new Map<string, Subject>();
      for (const sub of existingSubjects) {
        subjectBySlug.set(buildSubjectSlug(sub.code, sub.name), sub);
      }

      const savedSubjectsMap = new Map<string, Subject>();
      const newSlots: TimetableSlot[] = [];

      let colorCursor = existingSubjects.length;

      for (let i = 0; i < params.records.length; i += 1) {
        const rec = params.records[i];
        if (!rec || rec.dayOfWeek === null || !rec.startTime || !rec.endTime) {
          continue;
        }

        const cleanName = (rec.subjectName ?? rec.subjectCode ?? 'Untitled Subject').trim();
        const cleanCode = (rec.subjectCode ?? cleanName.slice(0, 6)).trim().toUpperCase();
        const slug = buildSubjectSlug(cleanCode, cleanName);

        let subject = subjectBySlug.get(slug);
        if (!subject) {
          const color = SUBJECT_PALETTE[colorCursor % SUBJECT_PALETTE.length] ?? '#4f46e5';
          colorCursor += 1;
          subject = {
            id: `sub-${activeSemester.id}-${slug}`,
            semesterId: activeSemester.id,
            code: cleanCode,
            name: cleanName,
            color,
            targetPercentage: profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET,
            instructor: rec.faculty?.trim() || undefined,
            createdAt: now,
            updatedAt: now,
          };
          subjectBySlug.set(slug, subject);
        } else {
          subject = {
            ...subject,
            name: cleanName,
            code: cleanCode,
            instructor: rec.faculty?.trim() || subject.instructor,
            updatedAt: now,
          };
          subjectBySlug.set(slug, subject);
        }

        savedSubjectsMap.set(subject.id, subject);

        newSlots.push({
          id: `slot-${activeSemester.id}-${i + 1}-${rec.dayOfWeek}-${rec.startTime.replace(':', '')}`,
          semesterId: activeSemester.id,
          subjectId: subject.id,
          dayOfWeek: rec.dayOfWeek as DayOfWeek,
          startTime: rec.startTime.trim(),
          endTime: rec.endTime.trim(),
          room: rec.room?.trim() || undefined,
          faculty: rec.faculty?.trim() || undefined,
          division: rec.division?.trim().toUpperCase() || undefined,
          batch: rec.batch?.trim().toUpperCase() || undefined,
          slotType: mapSessionTypeToSlotType(rec.sessionType),
          isVerified: true,
          sourceDraftId: params.draftId,
          createdAt: now,
          updatedAt: now,
        });
      }

      const subjectsToSave = Array.from(savedSubjectsMap.values());
      if (subjectsToSave.length > 0) {
        await db.subjects.bulkPut(subjectsToSave);
      }

      // Replace active slots for this semester with only the newly verified records
      await db.timetableSlots.where('semesterId').equals(activeSemester.id).delete();
      await db.timetableSlots.bulkPut(newSlots);

      if (params.draftId) {
        const existingJob = await db.aiImportJobs.get(params.draftId);
        if (existingJob) {
          let nextJson = existingJob.extractionResultJson;
          if (existingJob.extractionResultJson) {
            try {
              const parsed = JSON.parse(existingJob.extractionResultJson) as Record<
                string,
                unknown
              >;
              nextJson = JSON.stringify({ ...parsed, records: params.records });
            } catch {
              // Keep existing JSON if unparseable
            }
          }
          await db.aiImportJobs.update(params.draftId, {
            status: 'applied',
            extractionResultJson: nextJson,
            updatedAt: now,
          });
        }
      }

      return {
        semester: activeSemester,
        subjects: subjectsToSave,
        slots: newSlots.sort((a, b) => a.startTime.localeCompare(b.startTime)),
      };
    },
  );
}
