import 'fake-indexeddb/auto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/database';
import type { TextCellBox, TimetableExtractionResult } from '@/types';

import { validateTimetableFile } from './fileValidator';
import { detectTableGrid } from './tableDetector';
import {
  getExtractionDraft,
  saveExtractionDraft,
  updateDraftRecords,
} from './timetableDraftService';
import { parseTimetableGrids } from './timetableParser';

function createMinimalTwoPageTimetablePdf(): Uint8Array {
  const page1Stream = [
    'BT',
    '/F1 11 Tf',
    '40 740 Td (Time) Tj',
    '120 0 Td (Monday) Tj',
    '220 0 Td (Tuesday) Tj',
    'ET',
    'BT',
    '/F1 10 Tf',
    '40 710 Td (09:00 - 10:00) Tj',
    '120 0 Td (CS301 Operating Systems Theory Div A) Tj',
    '220 0 Td (CS302 DBMS Theory Div A) Tj',
    'ET',
    'BT',
    '/F1 10 Tf',
    '40 680 Td (10:15 - 11:15) Tj',
    '120 0 Td (CS303 Computer Networks Theory Div A) Tj',
    '220 0 Td (CS304 Artificial Intelligence) Tj',
    'ET',
  ].join('\n');

  const page2Stream = [
    'BT',
    '/F1 11 Tf',
    '40 740 Td (Day) Tj',
    '110 0 Td (14:00 - 16:00) Tj',
    'ET',
    'BT',
    '/F1 10 Tf',
    '40 710 Td (Wednesday) Tj',
    '110 0 Td (CS301 Operating Systems Lab Practical Batch B1) Tj',
    'ET',
  ].join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>\nendobj\n',
    `4 0 obj\n<< /Length ${page1Stream.length} >>\nstream\n${page1Stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    `6 0 obj\n<< /Length ${page2Stream.length} >>\nstream\n${page2Stream}\nendstream\nendobj\n`,
    '7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}

describe('Timetable Upload & AI Analysis Pipeline', () => {
  beforeEach(async () => {
    await db.open();
    await db.aiImportJobs.clear();
    await db.timetableSlots.clear();
  });

  it('validates supported formats (PDF, JPG, JPEG, PNG, WEBP) and rejects invalid files', () => {
    const pdfFile = new File([new Uint8Array([1, 2, 3])], 'timetable.pdf', {
      type: 'application/pdf',
    });
    const jpgFile = new File([new Uint8Array([1, 2, 3])], 'photo.jpg', { type: 'image/jpeg' });
    const jpegFile = new File([new Uint8Array([1, 2, 3])], 'scan.jpeg', { type: 'image/jpeg' });
    const pngFile = new File([new Uint8Array([1, 2, 3])], 'grid.png', { type: 'image/png' });
    const webpFile = new File([new Uint8Array([1, 2, 3])], 'mobile.webp', { type: 'image/webp' });
    const txtFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const emptyFile = new File([], 'empty.png', { type: 'image/png' });

    expect(validateTimetableFile(pdfFile).isValid).toBe(true);
    expect(validateTimetableFile(jpgFile).isValid).toBe(true);
    expect(validateTimetableFile(jpegFile).isValid).toBe(true);
    expect(validateTimetableFile(pngFile).isValid).toBe(true);
    expect(validateTimetableFile(webpFile).isValid).toBe(true);

    const invalidTxt = validateTimetableFile(txtFile);
    expect(invalidTxt.isValid).toBe(false);
    expect(invalidTxt.error).toContain('Unsupported');

    const invalidEmpty = validateTimetableFile(emptyFile);
    expect(invalidEmpty.isValid).toBe(false);
    expect(invalidEmpty.error).toContain('empty');
  });

  it('extracts multi-page embedded text via PDF.js and parses days, times, subjects, types, division & batch', async () => {
    const pdfBytes = createMinimalTwoPageTimetablePdf();
    const loadingTask = getDocument({ data: pdfBytes, verbosity: 0 });
    const pdfDoc = await loadingTask.promise;
    expect(pdfDoc.numPages).toBe(2);

    const grids = [];
    try {
      for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
        const page = await pdfDoc.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1.0 });
        const content = await page.getTextContent();
        const boxes: TextCellBox[] = [];

        for (const rawItem of content.items) {
          if (!('str' in rawItem)) continue;
          const text = String(rawItem.str ?? '').trim();
          if (!text) continue;
          const transform = rawItem.transform ?? [1, 0, 0, 1, 0, 0];
          boxes.push({
            text,
            x: Number(transform[4] ?? 0),
            y: Math.max(0, viewport.height - Number(transform[5] ?? 0)),
            width: Math.max(4, Number(rawItem.width ?? 10)),
            height: Math.max(8, Number(rawItem.height ?? 10)),
            confidence: 98,
            pageNumber,
          });
        }

        grids.push(detectTableGrid(boxes, pageNumber, 'pdf-text'));
      }
    } finally {
      await loadingTask.destroy();
    }

    const parsed = parseTimetableGrids(grids);

    expect(parsed.records.length).toBe(5);

    const monOs = parsed.records.find((r) => r.dayOfWeek === 1 && r.subjectCode === 'CS301');
    expect(monOs).toBeDefined();
    expect(monOs?.startTime).toBe('09:00');
    expect(monOs?.endTime).toBe('10:00');
    expect(monOs?.subjectName).toBe('Operating Systems');
    expect(monOs?.sessionType).toBe('theory');
    expect(monOs?.division).toBe('A');

    // CS304 Artificial Intelligence omits Theory/Practical keyword -> preserved as unknown + warning
    const tueAi = parsed.records.find((r) => r.dayOfWeek === 2 && r.subjectCode === 'CS304');
    expect(tueAi).toBeDefined();
    expect(tueAi?.sessionType).toBe('unknown');
    expect(tueAi?.needsReview).toBe(true);
    expect(tueAi?.warnings.some((w) => w.includes('Session type'))).toBe(true);

    // Page 2 Practical Lab with Batch B1
    const wedLab = parsed.records.find((r) => r.pageNumber === 2);
    expect(wedLab).toBeDefined();
    expect(wedLab?.dayOfWeek).toBe(3);
    expect(wedLab?.startTime).toBe('14:00');
    expect(wedLab?.endTime).toBe('16:00');
    expect(wedLab?.sessionType).toBe('practical');
    expect(wedLab?.batch).toBe('B1');
  });

  it('never invents missing subjects or times and flags uncertain OCR rows as warnings', () => {
    const noisyGrid = detectTableGrid(
      [
        { text: 'Monday', x: 100, y: 20, width: 60, height: 14, pageNumber: 1, confidence: 58 },
        { text: 'CS399', x: 100, y: 60, width: 50, height: 14, pageNumber: 1, confidence: 55 },
      ],
      1,
      'image-ocr',
    );

    const parsed = parseTimetableGrids([noisyGrid]);
    expect(parsed.records.length).toBe(1);
    const rec = parsed.records[0];
    expect(rec?.startTime).toBeNull();
    expect(rec?.endTime).toBeNull();
    expect(rec?.subjectName).toBeNull();
    expect(rec?.needsReview).toBe(true);
    expect(rec?.warnings.length).toBeGreaterThan(0);
  });

  it('saves extracted timetable strictly as an unverified draft in Dexie without activating timetableSlots', async () => {
    const sampleResult: TimetableExtractionResult = {
      providerId: 'local-pdf-ocr',
      fileName: 'sample-timetable.pdf',
      fileSizeBytes: 2048,
      sourceKind: 'pdf',
      pageCount: 1,
      pages: [
        {
          pageNumber: 1,
          mode: 'pdf-text',
          rotationApplied: 0,
          textItemCount: 12,
          lowQualityDetected: false,
          warnings: [],
        },
      ],
      records: [
        {
          id: 'draft-1-1',
          pageNumber: 1,
          dayOfWeek: 1,
          dayLabel: 'Monday',
          startTime: '09:00',
          endTime: '10:00',
          subjectCode: 'CS301',
          subjectName: 'Operating Systems',
          sessionType: 'theory',
          division: 'A',
          batch: null,
          room: 'LH-204',
          rawText: 'CS301 Operating Systems Theory Div A',
          confidence: 94,
          warnings: [],
          needsReview: false,
        },
      ],
      overallConfidence: 94,
      warnings: [],
      rawTextSummary: 'Monday 09:00 - 10:00 CS301 Operating Systems Theory Div A',
      extractedAt: new Date().toISOString(),
    };

    const job = await saveExtractionDraft(sampleResult);
    expect(job.status).toBe('parsed');
    expect(await db.timetableSlots.count()).toBe(0);

    const loaded = await getExtractionDraft(job.id);
    expect(loaded?.result.records[0]?.subjectCode).toBe('CS301');

    const updated = await updateDraftRecords(job.id, [
      {
        ...sampleResult.records[0]!,
        batch: 'B1',
      },
    ]);
    expect(updated.records[0]?.batch).toBe('B1');
    expect(await db.timetableSlots.count()).toBe(0);
  });
});
