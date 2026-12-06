import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  PageHeader,
} from '@/components';
import { ROUTES, WEEKDAY_LABELS } from '@/constants';
import { confirmVerifiedTimetable, getExtractionDraft, updateDraftRecords } from '@/services';
import type {
  DayOfWeek,
  DetectedSessionType,
  ParsedTimetableRecord,
  TimetableExtractionResult,
} from '@/types';
import {
  cn,
  extractDistinctFilterValues,
  filterTimetableRecords,
  parseTimeToMinutes,
  validateTimetableRecords,
} from '@/utils';

const DAY_OPTIONS: readonly { value: DayOfWeek; label: string }[] = [
  { value: 1, label: WEEKDAY_LABELS[1] },
  { value: 2, label: WEEKDAY_LABELS[2] },
  { value: 3, label: WEEKDAY_LABELS[3] },
  { value: 4, label: WEEKDAY_LABELS[4] },
  { value: 5, label: WEEKDAY_LABELS[5] },
  { value: 6, label: WEEKDAY_LABELS[6] },
  { value: 0, label: WEEKDAY_LABELS[0] },
];

function addMinutesToTime(startTime: string | null, durationMinutes: number): string | null {
  const startMin = parseTimeToMinutes(startTime);
  if (startMin === null) return null;
  const total = Math.min(23 * 60 + 59, startMin + durationMinutes);
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function TimetableVerificationView() {
  const { draftId } = useParams<{ draftId: string }>();
  const navigate = useNavigate();

  const [result, setResult] = useState<TimetableExtractionResult | null>(null);
  const [records, setRecords] = useState<ParsedTimetableRecord[]>([]);
  const [isLoading, setIsLoading] = useState(() => Boolean(draftId));
  const [error, setError] = useState<string | null>(() =>
    draftId ? null : 'Missing timetable draft ID.',
  );
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [showRawText, setShowRawText] = useState(false);

  const [divisionFilter, setDivisionFilter] = useState<string>('ALL');
  const [batchFilter, setBatchFilter] = useState<string>('ALL');

  useEffect(() => {
    if (!draftId) {
      return;
    }

    let active = true;
    getExtractionDraft(draftId)
      .then((loaded) => {
        if (!active) return;
        if (!loaded) {
          setError('Timetable draft was not found in IndexedDB.');
        } else {
          setResult(loaded.result);
          setRecords(loaded.result.records);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load timetable draft.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [draftId]);

  const distinctFilters = useMemo(() => extractDistinctFilterValues(records), [records]);

  const visibleRecords = useMemo(
    () =>
      filterTimetableRecords(records, {
        division: divisionFilter,
        batch: batchFilter,
      }),
    [batchFilter, divisionFilter, records],
  );

  // Validate all records (or active filtered cohort when filtered — keep full draft checked so no hidden conflict slips in)
  const validationReport = useMemo(() => validateTimetableRecords(records), [records]);

  const updateRecord = (id: string, patch: Partial<ParsedTimetableRecord>) => {
    setSavedNotice(null);
    setRecords((prev) =>
      prev.map((rec) => {
        if (rec.id !== id) return rec;
        const next = { ...rec, ...patch };
        next.needsReview =
          next.dayOfWeek === null ||
          !next.startTime ||
          !next.endTime ||
          (!next.subjectName && !next.subjectCode) ||
          next.sessionType === 'unknown';
        return next;
      }),
    );
  };

  const addMissingRecord = () => {
    setSavedNotice(null);
    const defaultDiv = divisionFilter !== 'ALL' ? divisionFilter : null;
    const defaultBatch = batchFilter !== 'ALL' ? batchFilter : null;

    setRecords((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}-${prev.length + 1}`,
        pageNumber: 1,
        dayOfWeek: 1,
        dayLabel: 'Monday',
        startTime: '09:00',
        endTime: '10:00',
        subjectCode: null,
        subjectName: null,
        sessionType: 'theory',
        division: defaultDiv,
        batch: defaultBatch,
        room: null,
        faculty: null,
        rawText: 'Manually added session',
        confidence: 100,
        warnings: [],
        needsReview: true,
      },
    ]);
  };

  const removeRecord = (id: string) => {
    setSavedNotice(null);
    setRecords((prev) => prev.filter((rec) => rec.id !== id));
  };

  const keepOnlyFilteredRecords = () => {
    setSavedNotice(null);
    setRecords(visibleRecords);
    setDivisionFilter('ALL');
    setBatchFilter('ALL');
  };

  const handleSaveDraft = async () => {
    if (!draftId) return;
    setIsSavingDraft(true);
    setError(null);
    try {
      const updated = await updateDraftRecords(draftId, records);
      setResult(updated);
      setSavedNotice('Draft corrections saved locally (still unverified/inactive).');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save draft corrections.');
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleConfirmTimetable = async () => {
    if (!validationReport.canConfirm) {
      return;
    }

    setIsConfirming(true);
    setError(null);
    try {
      await confirmVerifiedTimetable({
        draftId,
        records,
      });
      navigate(ROUTES.TIMETABLE, {
        replace: true,
        state: { confirmedCount: records.length },
      });
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to save verified timetable into Dexie.',
      );
    } finally {
      setIsConfirming(false);
    }
  };

  if (isLoading) {
    return <LoadingState message="Loading extracted timetable draft..." />;
  }

  if (error && !result) {
    return (
      <ErrorState
        title="Draft unavailable"
        description={error}
        onRetry={() => window.location.reload()}
      />
    );
  }

  const isFiltered = divisionFilter !== 'ALL' || batchFilter !== 'ALL';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Verify Timetable"
        subtitle={result ? `${result.fileName} • ${result.pageCount} page(s)` : 'Review sessions'}
        backTo={ROUTES.TIMETABLE_UPLOAD}
        backLabel="Back to Upload"
        action={
          <Badge variant={validationReport.canConfirm ? 'success' : 'warning'}>
            {validationReport.canConfirm ? 'Ready to Confirm' : 'Unverified Draft'}
          </Badge>
        }
      />

      {/* Verification Guard Status */}
      <Card
        className={
          validationReport.canConfirm
            ? 'border-emerald-300/80 bg-emerald-50/75 dark:border-emerald-500/30 dark:bg-emerald-950/30'
            : 'border-amber-300/80 bg-amber-50/75 dark:border-amber-500/30 dark:bg-amber-950/30'
        }
      >
        <div className="flex items-start gap-2.5">
          <Icon
            name={validationReport.canConfirm ? 'check-circle' : 'alert'}
            className={cn(
              'mt-0.5 h-4.5 w-4.5 shrink-0',
              validationReport.canConfirm
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400',
            )}
          />
          <div className="text-xs">
            <p className="font-extrabold text-aos-navy">
              {validationReport.canConfirm
                ? 'All records verified — ready to activate'
                : 'Unverified draft — fix conflicts & missing fields to activate'}
            </p>
            {validationReport.summaryErrors.length > 0 ? (
              <ul className="mt-1 space-y-0.5 text-amber-900 dark:text-amber-200">
                {validationReport.summaryErrors.map((msg) => (
                  <li key={msg}>• {msg}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-0.5 text-emerald-800 dark:text-emerald-200">
                Only verified records will be saved as your active timetable in IndexedDB.
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* Extraction Confidence & Raw Text */}
      {result ? (
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-aos-navy">Extraction Summary</h2>
              <p className="text-xs text-aos-muted">
                {records.length} total • {validationReport.duplicateGroupCount} duplicate(s) •{' '}
                {validationReport.overlapPairCount} overlap(s)
              </p>
            </div>
            <Badge
              variant={
                result.overallConfidence >= 80
                  ? 'success'
                  : result.overallConfidence >= 60
                    ? 'warning'
                    : 'danger'
              }
            >
              {result.overallConfidence}% Conf
            </Badge>
          </div>

          {result.rawTextSummary ? (
            <div>
              <button
                type="button"
                onClick={() => setShowRawText((prev) => !prev)}
                className="text-xs font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4"
              >
                {showRawText ? 'Hide Raw Extracted Text' : 'Inspect Raw Extracted Text'}
              </button>
              {showRawText ? (
                <pre className="mt-2 max-h-40 overflow-auto rounded-2xl bg-[#102442] p-3 text-[11px] whitespace-pre-wrap text-slate-100">
                  {result.rawTextSummary}
                </pre>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Division & Batch Filters */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold tracking-widest text-aos-muted uppercase">
            Filter by Division &amp; Batch
          </h2>
          {isFiltered ? (
            <button
              type="button"
              onClick={() => {
                setDivisionFilter('ALL');
                setBatchFilter('ALL');
              }}
              className="text-xs font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4"
            >
              Clear Filters
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <label className="block">
            <span className="text-xs font-bold text-aos-muted">Division</span>
            <select
              aria-label="Filter by division"
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              className="aos-select mt-1 py-2 text-xs"
            >
              <option value="ALL">All Divisions</option>
              {distinctFilters.divisions.map((div) => (
                <option key={div} value={div}>
                  Div {div}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-bold text-aos-muted">Batch</span>
            <select
              aria-label="Filter by batch"
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              className="aos-select mt-1 py-2 text-xs"
            >
              <option value="ALL">All Batches</option>
              {distinctFilters.batches.map((b) => (
                <option key={b} value={b}>
                  Batch {b}
                </option>
              ))}
            </select>
          </label>
        </div>

        {isFiltered && visibleRecords.length < records.length ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-aos-yellow/50 bg-aos-yellow/15 px-3 py-2 text-xs">
            <span className="font-semibold text-aos-navy">
              Showing {visibleRecords.length} of {records.length} records
            </span>
            <button
              type="button"
              onClick={keepOnlyFilteredRecords}
              className="font-extrabold text-aos-navy underline"
            >
              Keep Only Filtered
            </button>
          </div>
        ) : null}
      </Card>

      {error ? (
        <Card
          role="alert"
          className="border-red-200 bg-red-50/80 py-2.5 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          {error}
        </Card>
      ) : null}

      {savedNotice ? (
        <Card
          role="status"
          className="border-emerald-200 bg-emerald-50/80 py-2.5 text-xs font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {savedNotice}
        </Card>
      ) : null}

      {/* Header & Add Missing Record */}
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold text-aos-muted">
          Sessions ({visibleRecords.length}) • {validationReport.errorCount} with errors
        </p>
        <Button size="sm" variant="outline" onClick={addMissingRecord}>
          <Icon name="plus" className="h-3.5 w-3.5" />
          Add Record
        </Button>
      </div>

      {/* Editable Records List */}
      {visibleRecords.length === 0 ? (
        <EmptyState
          icon="calendar"
          title={isFiltered ? 'No sessions match this filter' : 'No timetable records yet'}
          description={
            isFiltered
              ? 'Clear the division/batch filter or add a missing record for this cohort.'
              : 'Add missing lectures or labs manually before confirming your timetable.'
          }
          actionLabel={isFiltered ? 'Clear Filters' : 'Add Missing Record'}
          onAction={() => {
            if (isFiltered) {
              setDivisionFilter('ALL');
              setBatchFilter('ALL');
            } else {
              addMissingRecord();
            }
          }}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {visibleRecords.map((rec, index) => {
            const issue = validationReport.byRecordId[rec.id];
            const hasErrors = Boolean(issue && issue.errors.length > 0);
            const hasWarnings = Boolean(issue && issue.warnings.length > 0);

            return (
              <Card
                key={rec.id}
                className={cn(
                  hasErrors
                    ? 'border-red-400/90'
                    : hasWarnings || rec.needsReview
                      ? 'border-aos-yellow'
                      : 'border-aos-border',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-extrabold text-aos-muted">#{index + 1}</span>
                    {issue?.isDuplicate ? <Badge variant="danger">Duplicate</Badge> : null}
                    {issue?.isOverlapping ? <Badge variant="danger">Overlap</Badge> : null}
                    {!hasErrors ? (
                      <Badge variant="success">Verified</Badge>
                    ) : (
                      <Badge variant="warning">Fix Required</Badge>
                    )}
                    <Badge variant="neutral">Pg {rec.pageNumber}</Badge>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeRecord(rec.id)}
                    className="text-xs font-bold text-red-600 hover:text-red-700 dark:text-red-400"
                  >
                    Delete
                  </button>
                </div>

                {issue && issue.errors.length > 0 ? (
                  <ul
                    role="alert"
                    className="mt-2 space-y-0.5 rounded-xl bg-red-500/10 px-3 py-2 text-[11px] font-semibold text-red-700 dark:text-red-200"
                  >
                    {issue.errors.map((errMsg) => (
                      <li key={errMsg}>• {errMsg}</li>
                    ))}
                  </ul>
                ) : null}

                {issue && issue.warnings.length > 0 ? (
                  <p className="mt-2 rounded-xl bg-aos-yellow/15 px-3 py-1.5 text-[11px] font-semibold text-aos-navy">
                    {issue.warnings.join(' ')}
                  </p>
                ) : null}

                {/* 10 Editable Fields */}
                <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                  <label className="col-span-2 block">
                    <span className="text-[11px] font-bold text-aos-muted">
                      Subject <span className="text-red-500">*</span>
                    </span>
                    <input
                      type="text"
                      value={rec.subjectName ?? ''}
                      placeholder="e.g., Operating Systems"
                      onChange={(e) =>
                        updateRecord(rec.id, { subjectName: e.target.value || null })
                      }
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">Subject Code</span>
                    <input
                      type="text"
                      value={rec.subjectCode ?? ''}
                      placeholder="e.g., CS301"
                      onChange={(e) =>
                        updateRecord(rec.id, { subjectCode: e.target.value || null })
                      }
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">
                      Theory / Practical <span className="text-red-500">*</span>
                    </span>
                    <select
                      value={rec.sessionType}
                      onChange={(e) =>
                        updateRecord(rec.id, {
                          sessionType: e.target.value as DetectedSessionType,
                        })
                      }
                      className="aos-select mt-1 py-2 text-xs"
                    >
                      <option value="theory">Theory</option>
                      <option value="practical">Practical</option>
                      <option value="tutorial">Tutorial</option>
                      <option value="unknown">Uncertain</option>
                    </select>
                  </label>

                  <label className="col-span-2 block">
                    <span className="text-[11px] font-bold text-aos-muted">
                      Day <span className="text-red-500">*</span>
                    </span>
                    <select
                      value={rec.dayOfWeek === null ? '' : String(rec.dayOfWeek)}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateRecord(rec.id, {
                          dayOfWeek: val === '' ? null : (Number(val) as DayOfWeek),
                        });
                      }}
                      className="aos-select mt-1 py-2 text-xs"
                    >
                      <option value="">Select day</option>
                      {DAY_OPTIONS.map((d) => (
                        <option key={d.value} value={String(d.value)}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">
                      Start Time <span className="text-red-500">*</span>
                    </span>
                    <input
                      type="time"
                      value={rec.startTime ?? ''}
                      onChange={(e) => updateRecord(rec.id, { startTime: e.target.value || null })}
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">
                      End Time <span className="text-red-500">*</span>
                    </span>
                    <input
                      type="time"
                      value={rec.endTime ?? ''}
                      onChange={(e) => updateRecord(rec.id, { endTime: e.target.value || null })}
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>

                  {/* Quick Time Slot Shift Helpers */}
                  {rec.startTime ? (
                    <div className="col-span-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-aos-muted">
                        Quick slot duration:
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateRecord(rec.id, {
                            endTime: addMinutesToTime(rec.startTime, 60),
                          })
                        }
                        className="rounded-full border border-aos-border bg-aos-bg px-2.5 py-0.5 text-[10px] font-bold text-aos-navy hover:border-aos-yellow"
                      >
                        1 hr
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateRecord(rec.id, {
                            endTime: addMinutesToTime(rec.startTime, 120),
                          })
                        }
                        className="rounded-full border border-aos-border bg-aos-bg px-2.5 py-0.5 text-[10px] font-bold text-aos-navy hover:border-aos-yellow"
                      >
                        2 hr (Lab)
                      </button>
                    </div>
                  ) : null}

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">Division</span>
                    <input
                      type="text"
                      value={rec.division ?? ''}
                      placeholder="e.g., A"
                      onChange={(e) => updateRecord(rec.id, { division: e.target.value || null })}
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">Batch</span>
                    <input
                      type="text"
                      value={rec.batch ?? ''}
                      placeholder="e.g., B1"
                      onChange={(e) => updateRecord(rec.id, { batch: e.target.value || null })}
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">Room</span>
                    <input
                      type="text"
                      value={rec.room ?? ''}
                      placeholder="e.g., LH-204"
                      onChange={(e) => updateRecord(rec.id, { room: e.target.value || null })}
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">Faculty</span>
                    <input
                      type="text"
                      value={rec.faculty ?? ''}
                      placeholder="e.g., Dr. Rao"
                      onChange={(e) => updateRecord(rec.id, { faculty: e.target.value || null })}
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>
                </div>

                {rec.rawText ? (
                  <p className="mt-2 truncate text-[10px] text-slate-400">
                    Source text: {rec.rawText}
                  </p>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      {/* Save Draft vs Confirm Active Timetable Actions */}
      <div className="space-y-2.5 pt-1">
        <Button
          fullWidth
          variant="outline"
          disabled={isSavingDraft || isConfirming}
          onClick={handleSaveDraft}
        >
          {isSavingDraft ? 'Saving Draft...' : 'Save Corrections as Draft'}
        </Button>

        <Button
          fullWidth
          size="lg"
          disabled={!validationReport.canConfirm || isConfirming || isSavingDraft}
          onClick={handleConfirmTimetable}
        >
          <Icon name="check-circle" className="h-5 w-5" />
          {isConfirming ? 'Activating Timetable...' : 'Confirm & Activate Timetable'}
        </Button>
      </div>
    </div>
  );
}
