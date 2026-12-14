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
  buildSemesterReportFilename,
  generateShareablePdfFile,
  previewPdfDocument,
  savePdfDocumentToDevice,
  sharePdfDocument,
  type GeneratedPdfResult,
} from '@/services/pdfExportService';
import type { AppPersistedState, Semester } from '@/types/domain';
import { getTodayISODate } from '@/utils/date';

export function useAttendancePdfExport(params: {
  state: AppPersistedState;
  activeSemester: Semester | null;
}) {
  const { state, activeSemester } = params;
  const todayISO = getTodayISODate();
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const generatingRef = useRef(false);
  const sharingRef = useRef(false);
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
        },
        { todayISO },
      ),
    [activeSemester?.id, state, todayISO],
  );

  const selectedSemesterLabel =
    activeSemester?.name ??
    (state.semesters.filter((s) => !s.deletedAt).map((s) => s.name).join(', ') || 'All Semesters');

  const filename = buildSemesterReportFilename(
    activeSemester?.name ?? (report.semesterLabels[0] || 'Semester'),
  );

  const generatePdf = async (): Promise<GeneratedPdfResult | null> => {
    if (generatingRef.current) return null;
    if (!state.profile) {
      setMessage('Add a student profile before generating an attendance report.');
      return null;
    }

    generatingRef.current = true;
    setIsGenerating(true);
    setMessage(null);
    try {
      const freshReport = buildAttendanceReport(
        state,
        {
          ...DEFAULT_REPORT_FILTERS,
          semesterId: activeSemester?.id ?? 'ALL',
        },
        { todayISO },
      );
      const html = buildAttendanceReportHtml(freshReport);
      let exported: { uri: string; filename: string; base64?: string } | null = null;
      try {
        exported = await generateShareablePdfFile(html, filename);
      } catch (fileError) {
        if (Platform.OS === 'web') throw fileError;
        await Print.printAsync({ html });
        const printOnlyResult: GeneratedPdfResult = { uri: '', filename, html, printOnly: true };
        setGeneratedPdf(printOnlyResult);
        setIsPreviewOpen(true);
        setMessage('Native print preview opened. Tap Share PDF to retry file export.');
        return printOnlyResult;
      }

      const nextPdf: GeneratedPdfResult = {
        uri: exported.uri,
        filename: exported.filename,
        html,
        base64: exported.base64,
      };
      setGeneratedPdf(nextPdf);
      setIsPreviewOpen(true);
      setMessage(`PDF ready: ${exported.filename}`);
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
    if (!generatedPdf) return;
    try {
      const msg = await previewPdfDocument(generatedPdf);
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
      let pdfToShare = forceFresh ? null : generatedPdf;
      if (!pdfToShare) {
        const freshReport = buildAttendanceReport(
          state,
          {
            ...DEFAULT_REPORT_FILTERS,
            semesterId: activeSemester?.id ?? 'ALL',
          },
          { todayISO },
        );
        const html = buildAttendanceReportHtml(freshReport);
        const exported = await generateShareablePdfFile(html, filename);
        pdfToShare = {
          uri: exported.uri,
          filename: exported.filename,
          html,
          base64: exported.base64,
        };
        setGeneratedPdf(pdfToShare);
      }

      if (Platform.OS === 'android' && isPreviewOpen) {
        setIsPreviewOpen(false);
        await new Promise((resolve) => setTimeout(resolve, 220));
      }

      const result = await sharePdfDocument({
        uri: pdfToShare.uri,
        html: pdfToShare.html,
        filename: pdfToShare.filename,
        base64: pdfToShare.base64,
      });

      if (result.sharedUri && result.sharedUri !== pdfToShare.uri) {
        setGeneratedPdf({ ...pdfToShare, uri: result.sharedUri });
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
    if (!generatedPdf) return;
    try {
      const result = await savePdfDocumentToDevice(generatedPdf);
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
    generatedPdf,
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
              {props.selectedSemesterLabel}
            </Text>
            <Text style={styles.previewPercent}>
              {overall.hasEligibleSessions ? `${overall.percentage.toFixed(2)}%` : 'No data'}
            </Text>
            <Text style={styles.previewMeta}>
              Present {overall.presentCount} · Absent {overall.absentCount} · Cancelled{' '}
              {overall.cancelledCount} · Not Marked {overall.pendingCount}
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
