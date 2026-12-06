import { useEffect, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Badge, Button, Card, Icon, PageHeader, ProgressBar, Switch } from '@/components';
import { ROUTES, getTimetableVerifyRoute } from '@/constants';
import { useTimetableExtraction } from '@/hooks';
import { ACCEPTED_TIMETABLE_ACCEPT_ATTR, listRecentExtractionDrafts } from '@/services';
import type { AIImportJob } from '@/types';

export function TimetableUploadView() {
  const navigate = useNavigate();
  const {
    selectedFile,
    validation,
    previews,
    rotation,
    enhanceContrast,
    isGeneratingPreview,
    isExtracting,
    progress,
    error,
    selectFile,
    rotatePreview,
    setEnhanceContrast,
    runExtraction,
    createManualBlankDraft,
    clearSelection,
  } = useTimetableExtraction();

  const [activePreviewPage, setActivePreviewPage] = useState(1);
  const [recentDrafts, setRecentDrafts] = useState<AIImportJob[]>([]);

  useEffect(() => {
    listRecentExtractionDrafts(4)
      .then(setRecentDrafts)
      .catch(() => setRecentDrafts([]));
  }, []);

  const handleFileInputChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setActivePreviewPage(1);
    await selectFile(file);
  };

  const handleAnalyze = async () => {
    const draftId = await runExtraction();
    if (draftId) {
      navigate(getTimetableVerifyRoute(draftId));
    }
  };

  const handleManualFallback = async () => {
    const draftId = await createManualBlankDraft();
    navigate(getTimetableVerifyRoute(draftId));
  };

  const currentPreview =
    previews.find((p) => p.pageNumber === activePreviewPage) ?? previews[0] ?? null;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Upload Timetable"
        subtitle="PDF, JPG, JPEG, PNG or WEBP • Local offline analysis"
        backTo={ROUTES.TIMETABLE}
        backLabel="Timetable"
      />

      {/* Upload Dropzone */}
      <Card>
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#102442] text-aos-yellow">
            <Icon name="sparkles" className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-sm font-extrabold text-aos-navy">AI &amp; OCR Timetable Scanner</h2>
            <p className="mt-0.5 text-xs text-aos-muted">
              Extracts embedded PDF text or runs local OCR on scanned pages and photos. Nothing is
              activated until you review and confirm.
            </p>
          </div>
        </div>

        <label
          htmlFor="timetable-file-input"
          className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-aos-border bg-aos-bg/70 px-4 py-8 text-center transition-colors hover:border-aos-yellow hover:bg-aos-yellow/10"
        >
          <Icon name="upload" className="h-7 w-7 text-aos-navy" />
          <span className="mt-2 text-sm font-extrabold text-aos-navy">
            {selectedFile ? selectedFile.name : 'Choose timetable file'}
          </span>
          <span className="mt-1 text-xs text-aos-muted">
            Supports PDF (multi-page), JPG, JPEG, PNG, WEBP up to 20 MB
          </span>
          <input
            id="timetable-file-input"
            type="file"
            accept={ACCEPTED_TIMETABLE_ACCEPT_ATTR}
            onChange={handleFileInputChange}
            disabled={isExtracting}
            className="sr-only"
          />
        </label>

        {selectedFile && validation?.isValid ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-aos-border bg-aos-bg/70 px-3 py-2 text-xs">
            <div className="flex items-center gap-2">
              <Badge variant="primary">{validation.extension?.toUpperCase()}</Badge>
              <span className="font-bold text-aos-navy">
                {(selectedFile.size / 1024).toFixed(1)} KB
              </span>
              {previews.length > 1 ? (
                <Badge variant="secondary">{previews.length} pages</Badge>
              ) : null}
            </div>
            <button
              type="button"
              onClick={clearSelection}
              disabled={isExtracting}
              className="font-bold text-aos-muted hover:text-aos-navy"
            >
              Clear
            </button>
          </div>
        ) : null}

        {validation?.warnings.length ? (
          <div className="mt-3 space-y-1.5">
            {validation.warnings.map((warning) => (
              <div
                key={warning}
                className="flex items-start gap-2 rounded-xl bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{warning}</span>
              </div>
            ))}
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-200"
          >
            <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
      </Card>

      {/* Preview Card */}
      {isGeneratingPreview ? (
        <Card className="py-8 text-center">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Rendering document preview...
          </p>
          <ProgressBar value={55} className="mx-auto mt-3 max-w-xs" />
        </Card>
      ) : null}

      {currentPreview ? (
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-aos-navy">Document Preview</h2>
              <p className="text-xs text-aos-muted">
                {currentPreview.width}×{currentPreview.height}px
                {currentPreview.hasEmbeddedText !== undefined
                  ? currentPreview.hasEmbeddedText
                    ? ' • Embedded PDF text detected'
                    : ' • Scanned page (OCR will run)'
                  : ''}
              </p>
            </div>

            {validation?.kind === 'image' ? (
              <Button size="sm" variant="outline" onClick={rotatePreview} disabled={isExtracting}>
                <Icon name="refresh" className="h-3.5 w-3.5" />
                Rotate ({rotation}°)
              </Button>
            ) : null}
          </div>

          {previews.length > 1 ? (
            <div className="flex items-center justify-between rounded-xl border border-aos-border bg-aos-bg/70 px-3 py-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={activePreviewPage <= 1}
                onClick={() => setActivePreviewPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </Button>
              <span className="text-xs font-extrabold text-aos-navy">
                Page {activePreviewPage} of {previews.length}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={activePreviewPage >= previews.length}
                onClick={() => setActivePreviewPage((p) => Math.min(previews.length, p + 1))}
              >
                Next
              </Button>
            </div>
          ) : null}

          <div className="overflow-hidden rounded-xl border border-aos-border bg-aos-bg">
            <img
              src={currentPreview.imageUrl}
              alt={`Timetable preview page ${currentPreview.pageNumber}`}
              className="mx-auto max-h-80 w-full object-contain"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-aos-border bg-aos-bg/70 p-3">
            <div>
              <p className="text-xs font-bold text-aos-navy">Enhance low-quality contrast</p>
              <p className="text-[11px] text-aos-muted">Helps OCR on dim photos or faint scans</p>
            </div>
            <Switch
              checked={enhanceContrast}
              onChange={setEnhanceContrast}
              ariaLabel="Enhance low-quality contrast before OCR"
            />
          </div>

          {progress ? (
            <div className="space-y-1.5 rounded-xl border border-aos-yellow/50 bg-aos-yellow/15 p-3">
              <div className="flex items-center justify-between text-xs font-bold text-aos-navy">
                <span>{progress.message}</span>
                <span>{progress.progress}%</span>
              </div>
              <ProgressBar value={progress.progress} tone="indigo" />
            </div>
          ) : null}

          <Button
            fullWidth
            size="lg"
            disabled={isExtracting || isGeneratingPreview}
            onClick={handleAnalyze}
          >
            <Icon name="sparkles" className="h-4.5 w-4.5" />
            {isExtracting ? 'Analyzing Timetable...' : 'Extract & Review Timetable'}
          </Button>
        </Card>
      ) : null}

      {/* Manual Fallback */}
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-aos-navy">Manual Correction Fallback</h2>
            <p className="mt-0.5 text-xs text-aos-muted">
              Skip OCR or create an editable draft directly if your scan is unreadable.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={handleManualFallback}
            disabled={isExtracting}
          >
            Manual Draft
          </Button>
        </div>
      </Card>

      {/* Unverified Drafts History */}
      {recentDrafts.length > 0 ? (
        <Card className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-aos-navy">Saved Unverified Drafts</h2>
            <Badge variant="warning">Not Activated</Badge>
          </div>

          <div className="space-y-2">
            {recentDrafts.map((draft) => (
              <Link
                key={draft.id}
                to={getTimetableVerifyRoute(draft.id)}
                className="flex items-center justify-between rounded-xl border border-aos-border p-3 transition-colors hover:border-aos-yellow hover:bg-aos-bg/70"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-aos-navy">
                    {draft.fileName ?? 'Timetable Draft'}
                  </p>
                  <p className="text-[11px] text-aos-muted">
                    {draft.sourceType.toUpperCase()} • Status: {draft.status}
                  </p>
                </div>
                <Icon name="chevron-right" className="h-4 w-4 text-aos-muted" />
              </Link>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
