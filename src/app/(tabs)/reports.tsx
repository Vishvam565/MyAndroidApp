import { File } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { useRouter } from 'expo-router';
import * as Print from 'expo-print';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ActionButton,
  Badge,
  Card,
  Chip,
  EmptyState,
  ProgressBar,
  SectionTitle,
} from '@/components/attend/UiPrimitives';
import { DEFAULT_ATTENDANCE_TARGET } from '@/constants/app';
import { useAppPalette } from '@/constants/palette';
import { useAttendance } from '@/context/AttendanceContext';
import {
  academicYearForSemester,
  buildAttendanceReport,
  buildAttendanceReportHtml,
  DEFAULT_REPORT_FILTERS,
  type AttendanceReportFilters,
  type AttendanceReportSession,
  type ReportStatusFilter,
} from '@/services/attendanceReportPdf';
import type { SubjectAttendanceBreakdown } from '@/utils/attendanceCalculationEngine';
import {
  generateShareablePdfFile,
  sharePdfDocument,
  type GeneratedPdfResult,
} from '@/services/pdfExportService';
import { getTodayISODate, shiftISODate } from '@/utils/date';

const STATUS_OPTIONS: readonly { id: ReportStatusFilter; label: string }[] = [
  { id: 'ALL', label: 'All statuses' },
  { id: 'PRESENT', label: 'Present' },
  { id: 'ABSENT', label: 'Absent' },
  { id: 'CANCELLED', label: 'Cancelled' },
  { id: 'NOT_MARKED', label: 'Not Marked' },
];

const CATEGORY_OPTIONS = [
  { id: 'ALL', label: 'All classes' },
  { id: 'THEORY', label: 'Theory' },
  { id: 'PRACTICAL', label: 'Practical' },
] as const;

function safeFilename(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'student';
}

function getAcademicYearLabel(year: string): string {
  if (year === 'ALL') return 'All academic years';
  return year === 'Unspecified' ? 'Year not specified' : year;
}

export default function ReportsScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const {
    state,
    activeSemester,
    isHydrated,
    storageError,
    syncStatus,
  } = useAttendance();
  const todayISO = getTodayISODate();
  const [filters, setFilters] = useState<AttendanceReportFilters>({
    ...DEFAULT_REPORT_FILTERS,
    semesterId: activeSemester?.id ?? 'ALL',
    academicYear: activeSemester
      ? academicYearForSemester(activeSemester, state.profile, activeSemester.id)
      : 'ALL',
    startDate: shiftISODate(todayISO, -29),
    endDate: todayISO,
  });
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const generatingRef = useRef(false);
  const sharingRef = useRef(false);
  const [generatedPdf, setGeneratedPdf] = useState<GeneratedPdfResult | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const academicYears = useMemo(() => {
    const years = new Set(
      state.semesters.map((semester) =>
        academicYearForSemester(semester, state.profile, activeSemester?.id),
      ),
    );
    if (state.profile?.academicYear) years.add(state.profile.academicYear);
    return [...years].sort((a, b) => b.localeCompare(a));
  }, [activeSemester?.id, state.profile, state.semesters]);

  const visibleSemesters = useMemo(
    () => state.semesters.filter((semester) =>
      filters.academicYear === 'ALL'
        || academicYearForSemester(semester, state.profile, activeSemester?.id) === filters.academicYear,
    ),
    [activeSemester?.id, filters.academicYear, state.profile, state.semesters],
  );

  const visibleSubjects = useMemo(() => {
    const semesterIds = new Set(
      filters.semesterId === 'ALL'
        ? visibleSemesters.map((semester) => semester.id)
        : visibleSemesters.filter((semester) => semester.id === filters.semesterId).map((semester) => semester.id),
    );
    return state.subjects.filter(
      (subject) => semesterIds.has(subject.semesterId) && !subject.deletedAt,
    );
  }, [filters.semesterId, state.subjects, visibleSemesters]);

  const report = useMemo(
    () => buildAttendanceReport(state, filters, { todayISO }),
    [filters, state, todayISO],
  );
  const overall = report.attendance.overall;
  const target = state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;
  const selectedSemesterLabel = filters.semesterId === 'ALL'
    ? visibleSemesters.map((semester) => semester.name).join(', ') || 'All semesters'
    : visibleSemesters.find((semester) => semester.id === filters.semesterId)?.name ?? 'Semester';
  const filename = `attendanceos-${safeFilename(selectedSemesterLabel)}-${todayISO}.pdf`;

  const setFilter = <K extends keyof AttendanceReportFilters>(
    key: K,
    value: AttendanceReportFilters[K],
  ) => setFilters((previous) => ({ ...previous, [key]: value }));

  const dayIndexFromMonday = (new Date(`${todayISO}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weekStart = shiftISODate(todayISO, -dayIndexFromMonday);
  const monthStart = `${todayISO.slice(0, 7)}-01`;

  const resetFilters = useCallback(() => {
    setFilters({
      ...DEFAULT_REPORT_FILTERS,
      semesterId: activeSemester?.id ?? 'ALL',
      academicYear: activeSemester
        ? academicYearForSemester(activeSemester, state.profile, activeSemester.id)
        : 'ALL',
      startDate: '',
      endDate: '',
    });
    setMessage(null);
  }, [activeSemester, state.profile]);

  const handleOpenSubject = useCallback(
    (subjectId: string) =>
      router.push({ pathname: '/subject/[id]', params: { id: subjectId } }),
    [router],
  );

  const generatePdf = async (): Promise<GeneratedPdfResult | null> => {
    if (generatingRef.current) return null;
    if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
      setMessage('Start date must be on or before end date.');
      return null;
    }
    if (!state.profile) {
      setMessage('Add a student profile before generating an attendance report.');
      return null;
    }

    generatingRef.current = true;
    setIsGenerating(true);
    setMessage(null);
    try {
      const html = buildAttendanceReportHtml(report);
      let exported: { uri: string; filename: string } | null = null;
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
    if (Platform.OS === 'web') {
      await Print.printAsync({ html: generatedPdf.html });
      setMessage('The browser print preview is open. Choose “Save as PDF” to download.');
      return;
    }
    try {
      let uriToPreview = generatedPdf.uri;
      if (!uriToPreview) {
        const recreated = await generateShareablePdfFile(generatedPdf.html, generatedPdf.filename);
        uriToPreview = recreated.uri;
        setGeneratedPdf({ uri: recreated.uri, filename: recreated.filename, html: generatedPdf.html });
      }
      const pdf = new File(uriToPreview);
      if (!(await pdf.canPreview({ mimeType: 'application/pdf' }))) {
        throw new Error('No PDF viewer is available on this device. Use Share PDF instead.');
      }
      await pdf.preview({ mimeType: 'application/pdf', title: generatedPdf.filename });
    } catch (error) {
      Alert.alert('Preview unavailable', error instanceof Error ? error.message : 'Could not open PDF preview.');
    }
  };

  const sharePdf = async (forceFresh = false) => {
    if (sharingRef.current) return;
    if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
      setMessage('Start date must be on or before end date.');
      return;
    }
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
        const html = buildAttendanceReportHtml(report);
        const exported = await generateShareablePdfFile(html, filename);
        pdfToShare = { uri: exported.uri, filename: exported.filename, html };
        setGeneratedPdf(pdfToShare);
      }

      // Dismiss any active Android Modal Dialog before launching native ShareSheet
      // so the chooser Activity is never obscured or blocked by a Dialog window.
      if (Platform.OS === 'android' && isPreviewOpen) {
        setIsPreviewOpen(false);
        await new Promise((resolve) => setTimeout(resolve, 220));
      }

      const result = await sharePdfDocument({
        uri: pdfToShare.uri,
        html: pdfToShare.html,
        filename: pdfToShare.filename,
      });

      if (result.sharedUri && result.sharedUri !== pdfToShare.uri) {
        setGeneratedPdf({
          uri: result.sharedUri,
          filename: pdfToShare.filename,
          html: pdfToShare.html,
        });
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
    if (Platform.OS === 'web') {
      await previewPdf();
      return;
    }
    if (Platform.OS === 'android') {
      try {
        let sourceUri = generatedPdf.uri;
        if (!sourceUri) {
          const recreated = await generateShareablePdfFile(generatedPdf.html, generatedPdf.filename);
          sourceUri = recreated.uri;
          setGeneratedPdf({ uri: recreated.uri, filename: recreated.filename, html: generatedPdf.html });
        }
        const permission = await LegacyFileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!permission.granted) {
          setMessage('Save cancelled. Choose a folder when prompted to save the PDF.');
          return;
        }
        const destination = await LegacyFileSystem.StorageAccessFramework.createFileAsync(
          permission.directoryUri,
          generatedPdf.filename.replace(/\.pdf$/i, ''),
          'application/pdf',
        );
        const bytes = await LegacyFileSystem.readAsStringAsync(sourceUri, {
          encoding: LegacyFileSystem.EncodingType.Base64,
        });
        await LegacyFileSystem.StorageAccessFramework.writeAsStringAsync(destination, bytes, {
          encoding: LegacyFileSystem.EncodingType.Base64,
        });
        setMessage(`Saved ${generatedPdf.filename}`);
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : 'Could not save the PDF.';
        setMessage(errMsg);
        Alert.alert('Save PDF Failed', errMsg);
      }
      return;
    }

    // iOS exposes the Files destination through its native share sheet.
    await sharePdf(false);
  };

  if (!isHydrated) {
    return <View style={[styles.center, { backgroundColor: p.background }]}><Text style={{ color: p.textSecondary }}>Loading saved attendance…</Text></View>;
  }

  if (storageError) {
    return <View style={[styles.center, { backgroundColor: p.background }]}><Text style={{ color: p.danger }}>Could not load attendance: {storageError}</Text></View>;
  }

  return (
    <>
      <ScrollView style={{ flex: 1, backgroundColor: p.background }} contentContainerStyle={styles.container}>
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.screenTitle, { color: p.text }]}>Attendance Reports</Text>
            <Text style={[styles.subtitle, { color: p.textSecondary }]}>Filtered from this profile’s saved attendance records{syncStatus.userId ? ` · ${syncStatus.userEmail ?? 'Cloud account'}` : ' · available offline'}</Text>
          </View>
          <Badge label={report.sessions.length ? `${report.sessions.length} classes` : 'No classes'} tone={report.sessions.length ? 'primary' : 'neutral'} />
        </View>

        <Card style={{ gap: 10 }}>
          <View style={styles.filterHeader}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[styles.sectionLabel, { color: p.text }]}>Report filters</Text>
              <Text style={[styles.caption, { color: p.textSecondary }]} numberOfLines={2}>
                {getAcademicYearLabel(filters.academicYear)} · {selectedSemesterLabel} · {filters.startDate || filters.endDate ? `${filters.startDate || '…'} to ${filters.endDate || '…'}` : 'All dates'}
              </Text>
              <Text style={[styles.caption, { color: p.textMuted }]} numberOfLines={1}>
                {filters.subjectId === 'ALL' ? 'All subjects' : visibleSubjects.find((subject) => subject.id === filters.subjectId)?.code ?? 'Selected subject'} · {CATEGORY_OPTIONS.find((option) => option.id === filters.category)?.label ?? 'All class types'} · {STATUS_OPTIONS.find((option) => option.id === filters.status)?.label ?? 'All statuses'}
              </Text>
            </View>
            <Pressable accessibilityRole="button" onPress={() => setIsFiltersOpen(true)} style={[styles.filterButton, { borderColor: p.border, backgroundColor: p.cardMuted }]}>
              <Text style={[styles.filterButtonText, { color: p.primary }]}>Edit</Text>
            </Pressable>
          </View>
        </Card>

        <Modal visible={isFiltersOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setIsFiltersOpen(false)}>
          <View style={[styles.modalRoot, { backgroundColor: p.background }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: p.text }]}>Report filters</Text>
                <Text style={[styles.caption, { color: p.textSecondary }]}>Narrow the report, then apply your choices.</Text>
              </View>
              <Pressable accessibilityRole="button" onPress={() => setIsFiltersOpen(false)} hitSlop={12}><Text style={[styles.closeText, { color: p.primary }]}>Close</Text></Pressable>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 13, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
              <Card style={{ gap: 13 }}>
                <View style={styles.filterHeader}>
                  <Text style={[styles.sectionLabel, { color: p.text }]}>Choose filters</Text>
                  <Pressable accessibilityRole="button" onPress={resetFilters} hitSlop={10}>
                    <Text style={[styles.resetText, { color: p.primary }]}>Reset</Text>
                  </Pressable>
                </View>
          <FilterGroup title="Academic year">
            <Chip label="All years" selected={filters.academicYear === 'ALL'} onPress={() => setFilters((prev) => ({ ...prev, academicYear: 'ALL', semesterId: 'ALL', subjectId: 'ALL' }))} />
            {academicYears.map((year) => <Chip key={year} label={getAcademicYearLabel(year)} selected={filters.academicYear === year} onPress={() => setFilters((prev) => ({ ...prev, academicYear: year, semesterId: 'ALL', subjectId: 'ALL' }))} />)}
          </FilterGroup>

          <FilterGroup title="Semester">
            <Chip label="All semesters" selected={filters.semesterId === 'ALL'} onPress={() => setFilters((prev) => ({ ...prev, semesterId: 'ALL', subjectId: 'ALL' }))} />
            {visibleSemesters.map((semester) => <Chip key={semester.id} label={semester.name} selected={filters.semesterId === semester.id} onPress={() => setFilters((prev) => ({ ...prev, semesterId: semester.id, subjectId: 'ALL' }))} />)}
          </FilterGroup>

          <FilterGroup title="Date range · DD-MM-YYYY">
            <View style={styles.dateFields}>
              <TextInput accessibilityLabel="Report start date" placeholder="Start date" placeholderTextColor={p.textMuted} value={filters.startDate} onChangeText={(value) => setFilter('startDate', value.trim())} autoCapitalize="none" style={[styles.dateInput, { color: p.text, borderColor: p.border, backgroundColor: p.cardMuted }]} />
              <Text style={{ color: p.textMuted }}>to</Text>
              <TextInput accessibilityLabel="Report end date" placeholder="End date" placeholderTextColor={p.textMuted} value={filters.endDate} onChangeText={(value) => setFilter('endDate', value.trim())} autoCapitalize="none" style={[styles.dateInput, { color: p.text, borderColor: p.border, backgroundColor: p.cardMuted }]} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              <Chip label="All dates" selected={!filters.startDate && !filters.endDate} onPress={() => setFilters((prev) => ({ ...prev, startDate: '', endDate: '' }))} />
              <Chip label="Today" selected={filters.startDate === todayISO && filters.endDate === todayISO} onPress={() => setFilters((prev) => ({ ...prev, startDate: todayISO, endDate: todayISO }))} />
              <Chip label="This week" selected={filters.startDate === weekStart && filters.endDate === todayISO} onPress={() => setFilters((prev) => ({ ...prev, startDate: weekStart, endDate: todayISO }))} />
              <Chip label="This month" selected={filters.startDate === monthStart && filters.endDate === todayISO} onPress={() => setFilters((prev) => ({ ...prev, startDate: monthStart, endDate: todayISO }))} />
              <Chip label="Last 7 days" selected={filters.startDate === shiftISODate(todayISO, -6) && filters.endDate === todayISO} onPress={() => setFilters((prev) => ({ ...prev, startDate: shiftISODate(todayISO, -6), endDate: todayISO }))} />
              <Chip label="Last 30 days" selected={filters.startDate === shiftISODate(todayISO, -29) && filters.endDate === todayISO} onPress={() => setFilters((prev) => ({ ...prev, startDate: shiftISODate(todayISO, -29), endDate: todayISO }))} />
            </ScrollView>
          </FilterGroup>

          <FilterGroup title="Subject">
            <Chip label="All subjects" selected={filters.subjectId === 'ALL'} onPress={() => setFilter('subjectId', 'ALL')} />
            {visibleSubjects.map((subject) => <Chip key={subject.id} label={`${subject.code} · ${subject.name}`} selected={filters.subjectId === subject.id} onPress={() => setFilter('subjectId', subject.id)} />)}
          </FilterGroup>

          <FilterGroup title="Class type">
            {CATEGORY_OPTIONS.map((option) => <Chip key={option.id} label={option.label} selected={filters.category === option.id} onPress={() => setFilter('category', option.id)} />)}
          </FilterGroup>

          <FilterGroup title="Attendance status">
            {STATUS_OPTIONS.map((option) => <Chip key={option.id} label={option.label} selected={filters.status === option.id} onPress={() => setFilter('status', option.id)} />)}
          </FilterGroup>
              </Card>
            </ScrollView>
            <ActionButton title="Apply filters" icon="checkmark-outline" onPress={() => setIsFiltersOpen(false)} />
          </View>
        </Modal>

        <Card style={{ gap: 12 }}>
          <View style={styles.summaryTop}>
            <View>
              <Text style={[styles.label, { color: p.textSecondary }]}>Overall attendance</Text>
              <Text style={[styles.bigPercent, { color: !overall.hasEligibleSessions ? p.text : overall.isOnTrack ? p.success : p.danger }]}>{overall.hasEligibleSessions ? `${overall.percentage.toFixed(1)}%` : '—'}</Text>
            </View>
            <Badge label={`${overall.presentCount}/${overall.totalEligibleSessions} present`} tone={overall.isOnTrack ? 'success' : 'danger'} />
          </View>
          <ProgressBar value={overall.percentage} target={target} height={10} />
          <Text style={[styles.caption, { color: p.textSecondary }]}>Attendance = Present ÷ (Present + Absent). Cancelled and Not Marked classes do not count toward the percentage.</Text>
          <View style={styles.miniGrid}>
            <MiniStat title="Present" count={overall.presentCount} />
            <MiniStat title="Absent" count={overall.absentCount} />
            <MiniStat title="Cancelled" count={overall.cancelledCount} />
            <MiniStat title="Not Marked" count={overall.pendingCount} />
          </View>
          <View style={styles.categoryRow}>
            <MiniStat title="Theory" pct={report.attendance.theory.percentage} total={report.attendance.theory.totalEligibleSessions} />
            <MiniStat title="Practical" pct={report.attendance.practical.percentage} total={report.attendance.practical.totalEligibleSessions} />
          </View>
          {overall.hasEligibleSessions && !overall.isOnTrack ? <Text style={[styles.warning, { color: p.danger }]}>Low attendance: below your {overall.targetPercentage}% target.</Text> : null}
        </Card>

        <View style={styles.reportActionRow}>
          <View style={{ flex: 1 }}>
            <ActionButton
              title={isGenerating ? 'Generating…' : 'Preview & Export PDF'}
              icon="document-text-outline"
              variant="secondary"
              disabled={isGenerating || isSharing || !state.profile}
              onPress={() => void generatePdf()}
            />
          </View>
          <View style={{ flex: 1 }}>
            <ActionButton
              title={isSharing ? 'Preparing…' : 'Share PDF'}
              icon="share-outline"
              variant="primary"
              disabled={isGenerating || isSharing || !state.profile}
              onPress={() => void sharePdf(true)}
            />
          </View>
        </View>
        {message ? <Text accessibilityLiveRegion="polite" style={[styles.message, { color: p.textSecondary }]}>{message}</Text> : null}

        <SectionTitle title="Subject breakdown" />
        {report.attendance.subjects.length === 0 ? (
          <EmptyState icon="bar-chart-outline" title="No matching attendance" message="Update the filters or record attendance to build a report." />
        ) : report.attendance.subjects.map((subject) => (
          <ReportSubjectCard
            key={subject.subjectId}
            subject={subject}
            onPressSubject={handleOpenSubject}
          />
        ))}

        <SectionTitle title={`Attendance history · ${report.sessions.length}`} />
        {report.sessions.slice(0, 100).map((session, index) => (
          <ReportHistoryRow
            key={`${session.date}-${session.id ?? session.subjectId}-${index}`}
            session={session}
          />
        ))}
        {report.sessions.length > 100 ? <Text style={[styles.caption, { color: p.textMuted }]}>Showing the latest 100 here. The PDF includes all {report.sessions.length} matching classes.</Text> : null}
      </ScrollView>

      <Modal visible={isPreviewOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setIsPreviewOpen(false)}>
        <View style={[styles.modalRoot, { backgroundColor: p.background }]}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}><Text style={[styles.modalTitle, { color: p.text }]}>PDF preview</Text><Text style={[styles.caption, { color: p.textSecondary }]} numberOfLines={1}>{generatedPdf?.filename}</Text></View>
            <Pressable accessibilityRole="button" onPress={() => setIsPreviewOpen(false)} hitSlop={12}><Text style={[styles.closeText, { color: p.primary }]}>Close</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.previewContent}>
            <View style={styles.previewPaper}>
              <Text style={styles.previewBrand}>▣ AttendanceOS</Text>
              <Text style={styles.previewTitle}>Attendance Summary</Text>
              <Text style={styles.previewMeta}>{state.profile?.studentName || 'Student'} · {selectedSemesterLabel}</Text>
              <Text style={styles.previewPercent}>{overall.hasEligibleSessions ? `${overall.percentage.toFixed(1)}%` : 'No data'}</Text>
              <Text style={styles.previewMeta}>Present {overall.presentCount} · Absent {overall.absentCount} · Cancelled {overall.cancelledCount} · Not Marked {overall.pendingCount}</Text>
              <View style={styles.previewDivider} />
              <Text style={styles.previewTitle}>Subject-wise report</Text>
              {report.attendance.subjects.map((subject) => <View key={subject.subjectId} style={styles.previewSubject}><Text style={styles.previewSubjectName}>{subject.subjectCode} · {subject.subjectName}</Text><Text style={styles.previewMeta}>Theory {subject.theory.totalEligibleSessions} · Practical {subject.practical.totalEligibleSessions} · Present {subject.overall.presentCount}/{subject.overall.totalEligibleSessions} · {subject.overall.hasEligibleSessions ? `${subject.overall.percentage.toFixed(1)}%` : 'No data'}</Text></View>)}
              <Text style={styles.previewMeta}>{report.sessions.length} detailed rows · Cancelled and Not Marked excluded from the attendance denominator.</Text>
            </View>
          </ScrollView>
          <View style={styles.modalActions}>
            <View style={styles.modalActionRow}>
              <View style={{ flex: 1 }}>
                <ActionButton title="Preview PDF" icon="eye-outline" variant="secondary" disabled={isSharing} onPress={() => void previewPdf()} />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton title="Save PDF" icon="download-outline" variant="outline" disabled={isSharing} onPress={() => void savePdf()} />
              </View>
            </View>
            <View style={styles.modalActionRow}>
              <View style={{ flex: 1 }}>
                <ActionButton title={isSharing ? 'Sharing…' : 'Share PDF'} icon="share-outline" variant="primary" disabled={isSharing || isGenerating} onPress={() => void sharePdf()} />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton title="Regenerate" icon="refresh-outline" variant="outline" disabled={isGenerating || isSharing} onPress={() => void generatePdf()} />
              </View>
            </View>
            <ActionButton title="Back to Reports" variant="outline" onPress={() => setIsPreviewOpen(false)} />
          </View>
          {message ? <Text accessibilityLiveRegion="polite" style={[styles.message, { color: p.textSecondary }]}>{message}</Text> : null}
        </View>
      </Modal>
    </>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const p = useAppPalette();
  return <View style={{ gap: 7 }}><Text style={[styles.filterTitle, { color: p.textSecondary }]}>{title}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>{children}</ScrollView></View>;
}

const ReportSubjectCard = React.memo(function ReportSubjectCard({
  subject,
  onPressSubject,
}: {
  subject: SubjectAttendanceBreakdown;
  onPressSubject: (subjectId: string) => void;
}) {
  const p = useAppPalette();
  return (
    <Pressable onPress={() => onPressSubject(subject.subjectId)}>
      <Card style={{ gap: 9 }}>
        <View style={styles.summaryTop}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.subjectCode, { color: p.primary }]}>{subject.subjectCode}</Text>
            <Text style={[styles.subjectName, { color: p.text }]}>{subject.subjectName}</Text>
          </View>
          <Text style={[styles.subjectPercent, { color: subject.overall.hasEligibleSessions ? subject.overall.isOnTrack ? p.success : p.danger : p.textMuted }]}>
            {subject.overall.hasEligibleSessions ? `${subject.overall.percentage.toFixed(1)}%` : '—'}
          </Text>
        </View>
        <ProgressBar value={subject.overall.percentage} target={subject.targetPercentage} color={subject.overall.isOnTrack ? subject.accentColor : p.danger} />
        <Text style={[styles.caption, { color: p.textSecondary }]}>
          Theory {subject.theory.totalEligibleSessions} · Practical {subject.practical.totalEligibleSessions} · {subject.overall.presentCount}P / {subject.overall.absentCount}A · Target {subject.targetPercentage}%
        </Text>
      </Card>
    </Pressable>
  );
});

const ReportHistoryRow = React.memo(function ReportHistoryRow({
  session,
}: {
  session: AttendanceReportSession;
}) {
  const p = useAppPalette();
  return (
    <Card style={styles.historyRow}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.subjectName, { color: p.text }]}>{session.subjectCode} · {session.subjectName}</Text>
        <Text style={[styles.caption, { color: p.textSecondary }]}>
          {session.date} · {session.dayLabel} · {session.startTime && session.endTime ? `${session.startTime}–${session.endTime} · ` : ''}{session.slotType === 'lab' ? 'Practical' : 'Theory'} · {session.semesterName}
        </Text>
        {session.notes ? <Text style={[styles.caption, { color: p.textMuted }]}>{session.notes}</Text> : null}
      </View>
      <Badge label={session.status === 'NOT_MARKED' ? 'Not Marked' : session.status} tone={session.status === 'PRESENT' ? 'success' : session.status === 'ABSENT' ? 'danger' : session.status === 'CANCELLED' ? 'neutral' : 'warning'} />
    </Card>
  );
});

function MiniStat({ title, pct, total, count }: { title: string; pct?: number; total?: number; count?: number }) {
  const p = useAppPalette();
  const value = count !== undefined ? String(count) : total ? `${pct?.toFixed(1)}%` : '—';
  return <View style={[styles.miniStat, { backgroundColor: p.cardMuted }]}><Text style={[styles.miniVal, { color: p.text }]}>{value}</Text><Text style={[styles.miniLabel, { color: p.textMuted }]}>{title}{total !== undefined ? ` · ${total}` : ''}</Text></View>;
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 13, paddingBottom: 112 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  screenTitle: { fontSize: 23, fontWeight: '800' },
  subtitle: { fontSize: 12, lineHeight: 18, marginTop: 3 },
  filterHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionLabel: { fontSize: 14, fontWeight: '800' },
  resetText: { fontSize: 12, fontWeight: '800' },
  filterTitle: { fontSize: 11, fontWeight: '700' },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingRight: 2 },
  filterButton: { minWidth: 62, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  filterButtonText: { fontSize: 13, fontWeight: '800' },
  dateFields: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateInput: { flex: 1, minWidth: 110, borderWidth: 1, borderRadius: 9, paddingHorizontal: 9, paddingVertical: 9, fontSize: 12 },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  label: { fontSize: 13, fontWeight: '600' },
  bigPercent: { fontSize: 32, fontWeight: '800', marginTop: 2 },
  caption: { fontSize: 11, lineHeight: 17 },
  warning: { fontSize: 12, fontWeight: '800' },
  miniGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  categoryRow: { flexDirection: 'row', gap: 8 },
  miniStat: { flex: 1, minWidth: '20%', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 5, alignItems: 'center' },
  miniVal: { fontSize: 14, fontWeight: '800' },
  miniLabel: { fontSize: 10, fontWeight: '600', marginTop: 3, textAlign: 'center' },
  subjectCode: { fontSize: 11, fontWeight: '800' },
  subjectName: { fontSize: 14, fontWeight: '700' },
  subjectPercent: { fontSize: 17, fontWeight: '800' },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  message: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
  modalRoot: { flex: 1, padding: 16, gap: 12 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#98a3b3' },
  modalTitle: { fontSize: 19, fontWeight: '800' },
  closeText: { fontSize: 13, fontWeight: '800' },
  previewContent: { paddingVertical: 5 },
  previewPaper: { backgroundColor: '#fff', padding: 18, borderRadius: 12, gap: 10 },
  previewBrand: { color: '#285900', fontSize: 18, fontWeight: '900' },
  previewTitle: { color: '#19351a', fontSize: 15, fontWeight: '800' },
  previewMeta: { color: '#657083', fontSize: 11, lineHeight: 17 },
  previewPercent: { color: '#285900', fontSize: 30, fontWeight: '900' },
  previewDivider: { height: 1, backgroundColor: '#dbe4d7', marginVertical: 4 },
  previewSubject: { borderTopWidth: 1, borderTopColor: '#e2e8df', paddingTop: 8 },
  previewSubjectName: { color: '#172033', fontSize: 12, fontWeight: '800' },
  reportActionRow: { flexDirection: 'row', gap: 8 },
  modalActions: { gap: 8, paddingBottom: 10 },
  modalActionRow: { flexDirection: 'row', gap: 8 },
});
