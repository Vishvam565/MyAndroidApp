import { db, ensureDatabaseInitialized } from '@/database';
import type { AIImportJob, ParsedTimetableRecord, TimetableExtractionResult } from '@/types';

/**
 * Persists extracted timetable results strictly as an unverified draft in `aiImportJobs`.
 * Never writes directly into active `timetableSlots`.
 */
export async function saveExtractionDraft(result: TimetableExtractionResult): Promise<AIImportJob> {
  await ensureDatabaseInitialized();

  const now = new Date().toISOString();
  const jobId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `draft-${crypto.randomUUID()}`
      : `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const job: AIImportJob = {
    id: jobId,
    sourceType: result.sourceKind === 'pdf' ? 'pdf' : 'image',
    fileName: result.fileName,
    rawInputPreview: result.rawTextSummary.slice(0, 600),
    status: 'parsed',
    extractionResultJson: JSON.stringify(result),
    createdAt: now,
    updatedAt: now,
  };

  await db.aiImportJobs.put(job);
  return job;
}

export async function getExtractionDraft(
  jobId: string,
): Promise<{ job: AIImportJob; result: TimetableExtractionResult } | null> {
  await ensureDatabaseInitialized();

  const job = await db.aiImportJobs.get(jobId);
  if (!job || !job.extractionResultJson) {
    return null;
  }

  try {
    const parsed = JSON.parse(job.extractionResultJson) as TimetableExtractionResult;
    return { job, result: parsed };
  } catch {
    return null;
  }
}

export async function updateDraftRecords(
  jobId: string,
  records: ParsedTimetableRecord[],
): Promise<TimetableExtractionResult> {
  await ensureDatabaseInitialized();

  const existing = await getExtractionDraft(jobId);
  if (!existing) {
    throw new Error('Timetable draft not found.');
  }

  const nextResult: TimetableExtractionResult = {
    ...existing.result,
    records,
  };

  await db.aiImportJobs.update(jobId, {
    extractionResultJson: JSON.stringify(nextResult),
    updatedAt: new Date().toISOString(),
  });

  return nextResult;
}

export async function listRecentExtractionDrafts(limit = 5): Promise<AIImportJob[]> {
  await ensureDatabaseInitialized();
  return db.aiImportJobs.orderBy('createdAt').reverse().limit(limit).toArray();
}

export async function deleteExtractionDraft(jobId: string): Promise<void> {
  await ensureDatabaseInitialized();
  await db.aiImportJobs.delete(jobId);
}
