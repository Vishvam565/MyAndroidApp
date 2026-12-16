import * as Print from 'expo-print';
import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ActionButton } from '@/components/attend/UiPrimitives';
import { useAppPalette } from '@/constants/palette';
import {
  buildAttendanceReport,
  buildAttendanceReportHtml,
  DEFAULT_REPORT_FILTERS,
  type AttendanceReportData,
} from '@/services/attendanceReportPdf';
import {
  buildReportSnapshotKey,
  buildSemesterReportFilename,
  previewPdfDocument,
  resolveSharedReportPdf,
  savePdfDocumentToDevice,
  sharePdfDocument,
  type GeneratedPdfResult,
} from '@/services/pdfExportService';
import type { AppPersistedState, Semester } from '@/types/domain';
import { getTodayISODate } from '@/utils/date';

export function useAttendancePdfExport(params: {
  state: AppPersistedState;
  activeSemester: Semester | null;
  todayISO?: string;
  startDate?: string;
  endDate?: string;
}) {
  const { state, activeSemester, startDate = '', endDate = '' } = params;
  const todayISO = params.todayISO ?? getTodayISODate();
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const generatingRef = useRef(false);
  const sharingRef = useRef(false);
  const latestGeneratedPdfRef = useRef<GeneratedPdfResult | null>(null);
  const inFlightPdfBuildRef = useRef<{
    snapshotKey: string;
    promise: Promise<GeneratedPdfResult>;
  } | null>(null);
  const [generatedPdf, setGeneratedPdf] = useState<GeneratedPdfResult | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const report = useMemo<AttendanceReportData>(
    () =>
      buildAttendanceReport(
        state,
        {
          ...DEFAULT_REPORT_FILTERS,
          semesterId: activeSemester?.id ?? 'ALL',
          startDate,
          endDate,
        },
        { todayISO },
      ),
    [activeSemester?.id, endDate, startDate, state, todayISO],
  );

  const selectedSemesterLabel =
    activeSemester?.name ??
    (state.semesters.filter((s) => !s.deletedAt).map((s) => s.name).join(', ') || 'All Semesters');

  const filename = buildSemesterReportFilename(
    activeSemester?.name ?? (report.semesterLabels[0] || 'Semester'),
  );

  const reportSnapshotKey = useMemo(
    () =>
      buildReportSnapshotKey({
        report,
        selectedSemesterLabel,
        activeSemester,
        profile: state.profile,
        startDate,
        endDate,
      }),
    [activeSemester, endDate, report, selectedSemesterLabel, startDate, state.profile],
  );

  const activeGeneratedPdf =
    generatedPdf && generatedPdf.snapshotKey === reportSnapshotKey
      ? generatedPdf
      : null;

  const ensureCurrentPdf = async (forceFresh = false): Promise<GeneratedPdfResult> => {
    const freshTodayISO = params.todayISO ?? getTodayISODate();
    if (
      !forceFresh &&
      inFlightPdfBuildRef.current &&
      inFlightPdfBuildRef.current.snapshotKey === reportSnapshotKey
    ) {
      return inFlightPdfBuildRef.current.promise;
    }

    const cachedCandidate =
      latestGeneratedPdfRef.current?.snapshotKey === reportSnapshotKey
        ? latestGeneratedPdfRef.current
        : activeGeneratedPdf;

    const buildPromise = resolveSharedReportPdf({
      state,
      activeSemester,
      todayISO: freshTodayISO,
      startDate,
      endDate,
      cachedPdf: cachedCandidate,
      forceFresh,
    }).then((resolved) => {
      latestGeneratedPdfRef.current = resolved.pdf;
      setGeneratedPdf(resolved.pdf);
      return resolved.pdf;
    });

    const entry = { snapshotKey: reportSnapshotKey, promise: buildPromise };
    inFlightPdfBuildRef.current = entry;
    try {
      return await buildPromise;
    } finally {
      if (inFlightPdfBuildRef.current === entry) {
        inFlightPdfBuildRef.current = null;
      }
    }
  };

  const generatePdf = async (forceFresh = true): Promise<GeneratedPdfResult | null> => {
    if (generatingRef.current) return null;
    if (!state.profile) {
      setMessage('Add a student profile before generating an attendance report.');
      return null;
    }

    generatingRef.current = true;
    setIsGenerating(true);
    setMessage(null);
    try {
      let nextPdf: GeneratedPdfResult;
      try {
        nextPdf = await ensureCurrentPdf(forceFresh);
      } catch (fileError) {
        if (Platform.OS === 'web') throw fileError;
        const html = buildAttendanceReportHtml(report);
        await Print.printAsync({ html });
        const printOnlyResult: GeneratedPdfResult = {
          uri: '',
          filename,
          html,
          printOnly: true,
          snapshotKey: reportSnapshotKey,
        };
        latestGeneratedPdfRef.current = printOnlyResult;
        setGeneratedPdf(printOnlyResult);
        setIsPreviewOpen(true);
        const detail = fileError instanceof Error ? fileError.message : '';
        setMessage(
          detail
            ? `System print preview opened (${detail}). Tap Share PDF to retry file export.`
            : 'Native print preview opened. Tap Share PDF to retry file export.',
        );
        return printOnlyResult;
      }

      setGeneratedPdf(nextPdf);
      setIsPreviewOpen(true);
      setMessage(`PDF ready: ${nextPdf.filename}`);
      return nextPdf;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Could not generate the PDF.';
      setMessage(errMsg);
      Alert.alert('PDF Generation Error', errMsg);
      return null;
    } finally {
      generatingRef.current = false;
      setIsGenerating(false);
    }
  };

  const previewPdf = async () => {
    if (!state.profile) return;
    try {
      const pdfToPreview = await ensureCurrentPdf(false);
      const msg = await previewPdfDocument(pdfToPreview);
      setMessage(msg);
    } catch (error) {
      Alert.alert(
        'Preview unavailable',
        error instanceof Error ? error.message : 'Could not open PDF preview.',
      );
    }
  };

  const sharePdf = async (forceFresh = false) => {
    if (sharingRef.current) return;
    if (!state.profile) {
      setMessage('Add a student profile before sharing an attendance report.');
      return;
    }

    sharingRef.current = true;
    setIsSharing(true);
    setMessage(null);
    try {
      const pdfToShare = await ensureCurrentPdf(forceFresh);

      if (Platform.OS === 'android' && isPreviewOpen) {
        setIsPreviewOpen(false);
        await new Promise((resolve) => setTimeout(resolve, 400));
      }

      const result = await sharePdfDocument({
        uri: pdfToShare.uri,
        html: pdfToShare.html,
        filename: pdfToShare.filename,
        base64: pdfToShare.base64,
      });

      if (result.sharedUri && result.sharedUri !== pdfToShare.uri) {
        const updated = { ...pdfToShare, uri: result.sharedUri };
        latestGeneratedPdfRef.current = updated;
        setGeneratedPdf(updated);
      }
      setMessage(result.message);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Could not share the PDF.';
      setMessage(errMsg);
      Alert.alert('Could Not Share PDF', errMsg);
    } finally {
      sharingRef.current = false;
      setIsSharing(false);
    }
  };

  const savePdf = async () => {
    if (!state.profile) return;
    try {
      const pdfToSave = await ensureCurrentPdf(false);
      const result = await savePdfDocumentToDevice(pdfToSave);
      setMessage(result.message);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Could not save the PDF.';
      setMessage(errMsg);
      Alert.alert('Save PDF Failed', errMsg);
    }
  };

  return {
    report,
    selectedSemesterLabel,
    isGenerating,
    isSharing,
    generatedPdf: activeGeneratedPdf,
    isPreviewOpen,
    setIsPreviewOpen,
    message,
    generatePdf,
    previewPdf,
    sharePdf,
    savePdf,
  };
}

export function AttendancePdfPreviewModal(props: {
  visible: boolean;
  onClose: () => void;
  generatedPdf: GeneratedPdfResult | null;
  studentName?: string;
  selectedSemesterLabel: string;
  report: AttendanceReportData;
  isGenerating: boolean;
  isSharing: boolean;
  message: string | null;
  onPreviewPdf: () => void;
  onSavePdf: () => void;
  onSharePdf: () => void;
  onRegeneratePdf: () => void;
}) {
  const p = useAppPalette();
  const overall = props.report.attendance.overall;

  return (
    <Modal
      visible={props.visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={props.onClose}
    >
      <View style={[styles.modalRoot, { backgroundColor: p.background }]}>
        <View style={styles.modalHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.modalTitle, { color: p.text }]}>Attendance PDF Report</Text>
            <Text style={[styles.caption, { color: p.textSecondary }]} numberOfLines={1}>
              {props.generatedPdf?.filename}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={props.onClose} hitSlop={12}>
            <Text style={[styles.closeText, { color: p.primary }]}>Close</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.previewContent}>
          <View style={styles.previewPaper}>
            <Text style={styles.previewBrand}>AttendanceOS · ATTENDANCE REPORT</Text>
            <Text style={styles.previewMeta}>
              {props.studentName ? `${props.studentName} · ` : ''}
              {props.selectedSemesterLabel} · Period {props.report.reportPeriodLabel}
            </Text>
            <Text style={styles.previewPercent}>
              {overall.hasEligibleSessions ? `${overall.percentage.toFixed(2)}%` : 'No data'}
            </Text>
            <Text style={styles.previewMeta}>
              Conducted {overall.totalEligibleSessions} · Present {overall.presentCount} · Absent{' '}
              {overall.absentCount} · Cancelled {overall.cancelledCount} · Not Marked{' '}
              {overall.pendingCount}
            </Text>
            <View style={styles.previewDivider} />
            <Text style={styles.previewTitle}>Subject-wise Attendance</Text>
            {props.report.attendance.subjects.map((subject) => (
              <View key={subject.subjectId} style={styles.previewSubject}>
                <Text style={styles.previewSubjectName}>
                  {subject.subjectCode} · {subject.subjectName}
                </Text>
                <Text style={styles.previewMeta}>
                  Theory {subject.theory.presentCount}/{subject.theory.totalEligibleSessions} ·
                  Practical {subject.practical.presentCount}/
                  {subject.practical.totalEligibleSessions} · Overall{' '}
                  {subject.overall.hasEligibleSessions
                    ? `${subject.overall.percentage.toFixed(2)}%`
                    : 'No data'}
                </Text>
              </View>
            ))}
            <Text style={styles.previewMeta}>
              {props.report.sessions.length} chronological class entries ·{' '}
              {props.report.holidays.length} holiday(s) · {props.report.cancelledEntries.length}{' '}
              cancelled
            </Text>
          </View>
        </ScrollView>

        <View style={styles.modalActions}>
          <View style={styles.modalActionRow}>
            <View style={{ flex: 1 }}>
              <ActionButton
                title="Preview PDF"
                icon="eye-outline"
                variant="secondary"
                disabled={props.isSharing}
                onPress={props.onPreviewPdf}
              />
            </View>
            <View style={{ flex: 1 }}>
              <ActionButton
                title="Save PDF"
                icon="download-outline"
                variant="outline"
                disabled={props.isSharing}
                onPress={props.onSavePdf}
              />
            </View>
          </View>
          <View style={styles.modalActionRow}>
            <View style={{ flex: 1 }}>
              <ActionButton
                title={props.isSharing ? 'Sharing…' : 'Share PDF'}
                icon="share-outline"
                variant="primary"
                disabled={props.isSharing || props.isGenerating}
                onPress={props.onSharePdf}
              />
            </View>
            <View style={{ flex: 1 }}>
              <ActionButton
                title="Regenerate"
                icon="refresh-outline"
                variant="outline"
                disabled={props.isGenerating || props.isSharing}
                onPress={props.onRegeneratePdf}
              />
            </View>
          </View>
          <ActionButton title="Back" variant="outline" onPress={props.onClose} />
        </View>
        {props.message ? (
          <Text accessibilityLiveRegion="polite" style={[styles.message, { color: p.textSecondary }]}>
            {props.message}
          </Text>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1, padding: 16, gap: 12 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#98a3b3',
  },
  modalTitle: { fontSize: 19, fontWeight: '800' },
  caption: { fontSize: 11, lineHeight: 17 },
  closeText: { fontSize: 13, fontWeight: '800' },
  previewContent: { paddingVertical: 5 },
  previewPaper: {
    backgroundColor: '#ffffff',
    padding: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C7DCF4',
    gap: 10,
  },
  previewBrand: { color: '#0B3B75', fontSize: 14, fontWeight: '900' },
  previewTitle: { color: '#0B3B75', fontSize: 14, fontWeight: '800' },
  previewMeta: { color: '#4A6484', fontSize: 11, lineHeight: 17 },
  previewPercent: { color: '#0B3B75', fontSize: 28, fontWeight: '900' },
  previewDivider: { height: 1, backgroundColor: '#D6E4F5', marginVertical: 4 },
  previewSubject: { borderTopWidth: 1, borderTopColor: '#E2ECF7', paddingTop: 8 },
  previewSubjectName: { color: '#162B4D', fontSize: 12, fontWeight: '800' },
  modalActions: { gap: 8, paddingBottom: 10 },
  modalActionRow: { flexDirection: 'row', gap: 8 },
  message: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
});
