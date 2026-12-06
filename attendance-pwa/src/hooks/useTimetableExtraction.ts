import { useCallback, useState } from 'react';

import {
  defaultTimetableExtractor,
  saveExtractionDraft,
  validateTimetableFile,
  type TimetableExtractionProvider,
} from '@/services';
import type {
  ExtractionProgress,
  FileValidationResult,
  ImageRotationDegrees,
  TimetableExtractionResult,
  TimetablePreviewPage,
} from '@/types';

export interface UseTimetableExtractionResult {
  selectedFile: File | null;
  validation: FileValidationResult | null;
  previews: TimetablePreviewPage[];
  rotation: ImageRotationDegrees;
  enhanceContrast: boolean;
  isGeneratingPreview: boolean;
  isExtracting: boolean;
  progress: ExtractionProgress | null;
  error: string | null;
  selectFile: (file: File | null) => Promise<void>;
  rotatePreview: () => Promise<void>;
  setEnhanceContrast: (enabled: boolean) => void;
  runExtraction: () => Promise<string | null>;
  createManualBlankDraft: () => Promise<string>;
  clearSelection: () => void;
}

export function useTimetableExtraction(
  provider: TimetableExtractionProvider = defaultTimetableExtractor,
): UseTimetableExtractionResult {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validation, setValidation] = useState<FileValidationResult | null>(null);
  const [previews, setPreviews] = useState<TimetablePreviewPage[]>([]);
  const [rotation, setRotation] = useState<ImageRotationDegrees>(0);
  const [enhanceContrast, setEnhanceContrast] = useState<boolean>(true);
  const [isGeneratingPreview, setIsGeneratingPreview] = useState<boolean>(false);
  const [isExtracting, setIsExtracting] = useState<boolean>(false);
  const [progress, setProgress] = useState<ExtractionProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPreviewForFile = useCallback(
    async (file: File, nextRotation: ImageRotationDegrees) => {
      setIsGeneratingPreview(true);
      try {
        const generated = await provider.generatePreview(file, {
          manualRotation: nextRotation,
        });
        setPreviews(generated);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Unable to generate file preview.';
        setError(message);
        setPreviews([]);
      } finally {
        setIsGeneratingPreview(false);
      }
    },
    [provider],
  );

  const selectFile = useCallback(
    async (file: File | null) => {
      setError(null);
      setProgress(null);
      setRotation(0);
      setPreviews([]);

      if (!file) {
        setSelectedFile(null);
        setValidation(null);
        return;
      }

      const result = validateTimetableFile(file);
      setSelectedFile(file);
      setValidation(result);

      if (!result.isValid) {
        setError(result.error ?? 'Invalid file selected.');
        return;
      }

      await loadPreviewForFile(file, 0);
    },
    [loadPreviewForFile],
  );

  const rotatePreview = useCallback(async () => {
    if (!selectedFile || !validation?.isValid || validation.kind !== 'image') {
      return;
    }
    const nextRotation = ((rotation + 90) % 360) as ImageRotationDegrees;
    setRotation(nextRotation);
    await loadPreviewForFile(selectedFile, nextRotation);
  }, [loadPreviewForFile, rotation, selectedFile, validation]);

  const runExtraction = useCallback(async (): Promise<string | null> => {
    if (!selectedFile || !validation?.isValid) {
      setError('Select a valid PDF, JPG, JPEG, PNG, or WEBP timetable first.');
      return null;
    }

    setError(null);
    setIsExtracting(true);
    setProgress({
      stage: 'validating',
      progress: 5,
      message: 'Starting timetable analysis...',
    });

    try {
      const extracted = await provider.extract(selectedFile, {
        manualRotation: rotation === 0 ? undefined : rotation,
        enhanceContrast,
        onProgress: setProgress,
      });

      const savedJob = await saveExtractionDraft(extracted);
      return savedJob.id;
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Timetable analysis failed. Try manual entry.';
      setError(message);
      return null;
    } finally {
      setIsExtracting(false);
    }
  }, [enhanceContrast, provider, rotation, selectedFile, validation]);

  const createManualBlankDraft = useCallback(async (): Promise<string> => {
    const emptyResult: TimetableExtractionResult = {
      providerId: 'manual-fallback',
      fileName: selectedFile?.name ?? 'Manual Timetable Draft',
      fileSizeBytes: selectedFile?.size ?? 0,
      sourceKind: validation?.kind ?? 'image',
      pageCount: Math.max(1, previews.length),
      pages: [],
      records: [
        {
          id: `manual-${Date.now()}`,
          pageNumber: 1,
          dayOfWeek: null,
          startTime: null,
          endTime: null,
          subjectCode: null,
          subjectName: null,
          sessionType: 'unknown',
          division: null,
          batch: null,
          room: null,
          rawText: '',
          confidence: 0,
          warnings: ['Manual entry — fill in day, times, and subject details.'],
          needsReview: true,
        },
      ],
      overallConfidence: 0,
      warnings: ['Created via manual correction fallback. Timetable is unverified and inactive.'],
      rawTextSummary: '',
      extractedAt: new Date().toISOString(),
    };

    const job = await saveExtractionDraft(emptyResult);
    return job.id;
  }, [previews.length, selectedFile, validation]);

  const clearSelection = useCallback(() => {
    setSelectedFile(null);
    setValidation(null);
    setPreviews([]);
    setRotation(0);
    setProgress(null);
    setError(null);
  }, []);

  return {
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
  };
}
