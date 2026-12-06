import { jsPDF } from 'jspdf';
import Papa from 'papaparse';

import type { AttendanceMetrics } from '@/utils';

import { buildReportFilename, type GeneratedAttendanceReport } from './reportService';

export const REPORT_CSV_HEADERS = [
  'Report Date',
  'Report Type',
  'Period Start',
  'Period End',
  'Student Name',
  'College',
  'Branch / Department',
  'Semester',
  'Division',
  'Batch',
  'Academic Year',
  'Category Scope',
  'Subject Code',
  'Subject Name',
  'Target %',
  'Present',
  'Absent',
  'Cancelled',
  'Pending',
  'Total Eligible',
  'Attendance %',
  'Status',
] as const;

export type ReportCsvRow = Record<(typeof REPORT_CSV_HEADERS)[number], string | number>;

function pickScopedMetrics(
  report: GeneratedAttendanceReport,
  subject: GeneratedAttendanceReport['subjects'][number],
): AttendanceMetrics {
  if (report.period.category === 'THEORY') return subject.theory;
  if (report.period.category === 'PRACTICAL') return subject.practical;
  return subject.overall;
}

function formatMetricsStatus(metrics: AttendanceMetrics): string {
  if (!metrics.hasEligibleSessions) return 'No Eligible Sessions';
  return metrics.isOnTrack ? 'On Track' : 'Below Threshold';
}

/**
 * Generates an RFC-4180 compliant CSV string using PapaParse.
 * Includes a normalized tabular row per subject plus an Aggregate Overall Summary row.
 */
export function generateReportCsv(report: GeneratedAttendanceReport): string {
  const scopeLabel =
    report.period.category === 'THEORY'
      ? 'Theory'
      : report.period.category === 'PRACTICAL'
        ? 'Practical'
        : 'Overall';

  const periodStart = report.period.startDate ?? 'Term Start';
  const periodEnd = report.period.endDate ?? report.reportDateISO;

  const baseMeta = {
    'Report Date': report.reportDateISO,
    'Report Type': report.period.title,
    'Period Start': periodStart,
    'Period End': periodEnd,
    'Student Name': report.student.studentName,
    College: report.student.collegeName,
    'Branch / Department': report.student.department,
    Semester: report.student.semester,
    Division: report.student.division,
    Batch: report.student.batch,
    'Academic Year': report.student.academicYear,
    'Category Scope': scopeLabel,
  };

  const rows: ReportCsvRow[] = report.subjects.map((subject) => {
    const metrics = pickScopedMetrics(report, subject);
    return {
      ...baseMeta,
      'Subject Code': subject.subjectCode,
      'Subject Name': subject.subjectName,
      'Target %': subject.targetPercentage,
      Present: metrics.presentCount,
      Absent: metrics.absentCount,
      Cancelled: metrics.cancelledCount,
      Pending: metrics.pendingCount,
      'Total Eligible': metrics.totalEligibleSessions,
      'Attendance %': metrics.hasEligibleSessions ? metrics.percentage.toFixed(2) : '0.00',
      Status: formatMetricsStatus(metrics),
    };
  });

  rows.push({
    ...baseMeta,
    'Subject Code': 'OVERALL',
    'Subject Name': `Aggregate (${scopeLabel})`,
    'Target %': report.student.targetPercentage,
    Present: report.activeMetrics.presentCount,
    Absent: report.activeMetrics.absentCount,
    Cancelled: report.activeMetrics.cancelledCount,
    Pending: report.activeMetrics.pendingCount,
    'Total Eligible': report.activeMetrics.totalEligibleSessions,
    'Attendance %': report.activeMetrics.hasEligibleSessions
      ? report.activeMetrics.percentage.toFixed(2)
      : '0.00',
    Status: formatMetricsStatus(report.activeMetrics),
  });

  const csvBody = Papa.unparse(rows, {
    columns: [...REPORT_CSV_HEADERS],
    newline: '\r\n',
  });

  return `\uFEFF${csvBody}`;
}

export function generateReportCsvBlob(report: GeneratedAttendanceReport): Blob {
  const csv = generateReportCsv(report);
  return new Blob([csv], { type: 'text/csv;charset=utf-8;' });
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 3))}...`;
}

/**
 * Generates a clean multi-page A4 PDF report using jsPDF.
 */
export function generateReportPdfDocument(report: GeneratedAttendanceReport): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: false,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Header Navy Band
  doc.setFillColor(16, 36, 66);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(255, 185, 0);
  doc.rect(0, 34, pageWidth, 2, 'F');

  doc.setTextColor(255, 185, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('ATTENDANCEOS • OFFICIAL ATTENDANCE REPORT', margin, 12);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text(report.period.title, margin, 21);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Report Date: ${report.reportDateISO}   |   Period: ${report.period.label}`, margin, 28);

  let y = 44;

  // Student Information Box
  doc.setFillColor(255, 250, 242);
  doc.setDrawColor(232, 223, 210);
  doc.roundedRect(margin, y, contentWidth, 28, 3, 3, 'FD');

  doc.setTextColor(16, 36, 66);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('STUDENT INFORMATION', margin + 4, y + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(24, 42, 67);
  doc.text(`Name: ${truncateText(report.student.studentName, 36)}`, margin + 4, y + 13);
  doc.text(`College: ${truncateText(report.student.collegeName, 44)}`, margin + 88, y + 13);
  doc.text(`Branch: ${truncateText(report.student.department, 36)}`, margin + 4, y + 19);
  doc.text(
    `Class: ${report.student.semester} • Div ${report.student.division} • Batch ${report.student.batch}`,
    margin + 88,
    y + 19,
  );
  doc.text(`Academic Year: ${report.student.academicYear}`, margin + 4, y + 24.5);
  doc.text(`Target Threshold: ${report.student.targetPercentage}%`, margin + 88, y + 24.5);

  y += 35;

  // Attendance Summary KPI Strip
  const kpiWidth = (contentWidth - 10) / 6;
  const kpis = [
    {
      label: 'Attendance %',
      value: report.activeMetrics.hasEligibleSessions
        ? `${report.activeMetrics.percentage.toFixed(1)}%`
        : '—',
      accent: report.activeMetrics.isOnTrack ? [22, 163, 74] : [220, 38, 38],
    },
    {
      label: 'Present',
      value: String(report.activeMetrics.presentCount),
      accent: [22, 163, 74],
    },
    {
      label: 'Absent',
      value: String(report.activeMetrics.absentCount),
      accent: [220, 38, 38],
    },
    {
      label: 'Cancelled',
      value: String(report.activeMetrics.cancelledCount),
      accent: [105, 117, 134],
    },
    {
      label: 'Pending',
      value: String(report.activeMetrics.pendingCount),
      accent: [180, 120, 0],
    },
    {
      label: 'Eligible',
      value: String(report.activeMetrics.totalEligibleSessions),
      accent: [16, 36, 66],
    },
  ] as const;

  kpis.forEach((kpi, i) => {
    const x = margin + i * (kpiWidth + 2);
    doc.setFillColor(244, 238, 229);
    doc.setDrawColor(232, 223, 210);
    doc.roundedRect(x, y, kpiWidth, 18, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(105, 117, 134);
    doc.text(kpi.label, x + kpiWidth / 2, y + 5.5, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(kpi.accent[0], kpi.accent[1], kpi.accent[2]);
    doc.text(kpi.value, x + kpiWidth / 2, y + 13.5, { align: 'center' });
  });

  y += 23;

  // Theory vs Practical Split Summary Line
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(105, 117, 134);
  const theoryText = report.theory.hasEligibleSessions
    ? `${report.theory.percentage.toFixed(1)}% (${report.theory.presentCount}/${report.theory.totalEligibleSessions})`
    : 'No sessions';
  const practicalText = report.practical.hasEligibleSessions
    ? `${report.practical.percentage.toFixed(1)}% (${report.practical.presentCount}/${report.practical.totalEligibleSessions})`
    : 'No sessions';
  doc.text(
    `Theory: ${theoryText}   |   Practical: ${practicalText}   |   Cancelled & Pending excluded from percentage`,
    margin,
    y,
  );

  y += 7;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm <= pageHeight - 16) return;
    doc.addPage();
    y = 18;
  };

  // Subject Breakdown Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(16, 36, 66);
  doc.text('Subject-Wise Attendance Breakdown', margin, y);
  y += 4;

  const drawSubjectHeader = () => {
    doc.setFillColor(16, 36, 66);
    doc.rect(margin, y, contentWidth, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('Code', margin + 2.5, y + 5.3);
    doc.text('Subject Name', margin + 22, y + 5.3);
    doc.text('Pres', margin + 96, y + 5.3, { align: 'right' });
    doc.text('Abs', margin + 109, y + 5.3, { align: 'right' });
    doc.text('Can', margin + 122, y + 5.3, { align: 'right' });
    doc.text('Pend', margin + 136, y + 5.3, { align: 'right' });
    doc.text('Att %', margin + 155, y + 5.3, { align: 'right' });
    doc.text('Status', margin + 180, y + 5.3, { align: 'right' });
    y += 8;
  };

  drawSubjectHeader();

  if (report.subjects.length === 0) {
    doc.setFillColor(255, 250, 242);
    doc.rect(margin, y, contentWidth, 8, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(105, 117, 134);
    doc.text('No subjects or sessions matched this report filter.', margin + 4, y + 5.3);
    y += 10;
  } else {
    report.subjects.forEach((subject, idx) => {
      if (y + 8 > pageHeight - 16) {
        doc.addPage();
        y = 18;
        drawSubjectHeader();
      }
      const metrics = pickScopedMetrics(report, subject);
      if (idx % 2 === 0) {
        doc.setFillColor(255, 250, 242);
      } else {
        doc.setFillColor(248, 244, 236);
      }
      doc.setDrawColor(232, 223, 210);
      doc.rect(margin, y, contentWidth, 7.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(16, 36, 66);
      doc.text(truncateText(subject.subjectCode, 10), margin + 2.5, y + 5);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(24, 42, 67);
      doc.text(truncateText(subject.subjectName, 34), margin + 22, y + 5);

      doc.text(String(metrics.presentCount), margin + 96, y + 5, { align: 'right' });
      doc.text(String(metrics.absentCount), margin + 109, y + 5, { align: 'right' });
      doc.text(String(metrics.cancelledCount), margin + 122, y + 5, { align: 'right' });
      doc.text(String(metrics.pendingCount), margin + 136, y + 5, { align: 'right' });

      doc.setFont('helvetica', 'bold');
      doc.text(
        metrics.hasEligibleSessions ? `${metrics.percentage.toFixed(1)}%` : '—',
        margin + 155,
        y + 5,
        { align: 'right' },
      );

      doc.setFont('helvetica', 'normal');
      const statusLabel = !metrics.hasEligibleSessions
        ? 'No Marks'
        : metrics.isOnTrack
          ? 'On Track'
          : 'Low';
      doc.setTextColor(
        !metrics.hasEligibleSessions ? 105 : metrics.isOnTrack ? 22 : 220,
        !metrics.hasEligibleSessions ? 117 : metrics.isOnTrack ? 163 : 38,
        !metrics.hasEligibleSessions ? 134 : metrics.isOnTrack ? 74 : 38,
      );
      doc.text(statusLabel, margin + 180, y + 5, { align: 'right' });
      y += 7.5;
    });
  }

  // Session Details Section
  if (report.sessions.length > 0) {
    y += 8;
    ensureSpace(22);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(16, 36, 66);
    doc.text(`Session Log (${report.sessions.length})`, margin, y);
    y += 4;

    const drawSessionHeader = () => {
      doc.setFillColor(16, 36, 66);
      doc.rect(margin, y, contentWidth, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text('Date', margin + 2.5, y + 5);
      doc.text('Time', margin + 28, y + 5);
      doc.text('Subject', margin + 58, y + 5);
      doc.text('Type', margin + 142, y + 5);
      doc.text('Status', margin + 180, y + 5, { align: 'right' });
      y += 7.5;
    };

    drawSessionHeader();

    report.sessions.forEach((entry, idx) => {
      if (y + 7.5 > pageHeight - 16) {
        doc.addPage();
        y = 18;
        drawSessionHeader();
      }
      doc.setFillColor(
        idx % 2 === 0 ? 255 : 248,
        idx % 2 === 0 ? 250 : 244,
        idx % 2 === 0 ? 242 : 236,
      );
      doc.setDrawColor(232, 223, 210);
      doc.rect(margin, y, contentWidth, 7, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(24, 42, 67);
      doc.text(entry.date, margin + 2.5, y + 4.8);
      doc.text(
        entry.startTime && entry.endTime ? `${entry.startTime}-${entry.endTime}` : '—',
        margin + 28,
        y + 4.8,
      );
      doc.text(truncateText(`${entry.subjectCode} ${entry.subjectName}`, 42), margin + 58, y + 4.8);
      doc.text(entry.categoryLabel, margin + 142, y + 4.8);
      doc.setFont('helvetica', 'bold');
      doc.text(entry.status, margin + 180, y + 4.8, { align: 'right' });
      y += 7;
    });
  }

  // Page Footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(105, 117, 134);
    doc.text(`Generated offline by AttendanceOS • ${report.reportDateISO}`, margin, pageHeight - 8);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  return doc;
}

export function generateReportPdfBytes(report: GeneratedAttendanceReport): Uint8Array {
  const doc = generateReportPdfDocument(report);
  const buffer = doc.output('arraybuffer');
  return new Uint8Array(buffer);
}

export function generateReportPdfBlob(report: GeneratedAttendanceReport): Blob {
  const bytes = generateReportPdfBytes(report);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/pdf' });
}

/**
 * Triggers a local offline download compatible with desktop and Android Chrome/WebView browsers.
 * Delays revoking the object URL so mobile download managers finish reading the blob.
 */
export function downloadBlobOffline(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export function canShareReportFiles(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File === 'function'
  );
}

/**
 * Uses the native Web Share API with file attachments when supported on Android/iOS,
 * falling back seamlessly to offline blob download on desktop or unsupported WebViews.
 */
export async function exportOrShareReportFile(params: {
  report: GeneratedAttendanceReport;
  format: 'pdf' | 'csv';
  preferShare?: boolean;
}): Promise<{ outcome: 'shared' | 'downloaded' | 'cancelled'; filename: string }> {
  const filename = buildReportFilename(params.report, params.format);
  const blob =
    params.format === 'pdf'
      ? generateReportPdfBlob(params.report)
      : generateReportCsvBlob(params.report);
  const mimeType = params.format === 'pdf' ? 'application/pdf' : 'text/csv;charset=utf-8';

  if (params.preferShare && canShareReportFiles()) {
    try {
      const file = new File([blob], filename, { type: mimeType });
      const canShare =
        typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
      if (canShare) {
        await navigator.share({
          files: [file],
          title: `AttendanceOS — ${params.report.period.title}`,
          text: `${params.report.student.studentName} (${params.report.period.label})`,
        });
        return { outcome: 'shared', filename };
      }
    } catch (error: unknown) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return { outcome: 'cancelled', filename };
      }
      // Fall back to direct offline download if Web Share fails on this device
    }
  }

  downloadBlobOffline(blob, filename);
  return { outcome: 'downloaded', filename };
}
