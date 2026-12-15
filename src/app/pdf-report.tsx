import React, { useCallback, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  AttendancePdfPreviewModal,
  useAttendancePdfExport,
} from '@/components/attend/AttendancePdfExportModal';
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
import { useAttendanceData } from '@/context/AttendanceContext';
import { shiftISODate } from '@/utils/date';

const ISO_DATE_INPUT_RE =
  /^\d{4}-(?:(?:01|03|05|07|08|10|12)-(?:0[1-9]|[12]\d|3[01])|(?:04|06|09|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-9]))$/;

export default function PdfReportScreen() {
  const p = useAppPalette();
  const {
    state,
    activeSemester,
    todayISO,
    isHydrated,
    storageError,
  } = useAttendanceData();

  const defaultFromDate =
    activeSemester?.startDate && activeSemester.startDate <= todayISO
      ? activeSemester.startDate
      : shiftISODate(todayISO, -30);
  const semesterScopeKey = `${activeSemester?.id ?? 'ALL'}:${defaultFromDate}`;
  const [customRange, setCustomRange] = useState<{
    scopeKey: string;
    fromDate: string;
    toDate: string;
  } | null>(null);

  const activeRange =
    customRange && customRange.scopeKey === semesterScopeKey
      ? customRange
      : { scopeKey: semesterScopeKey, fromDate: defaultFromDate, toDate: todayISO };

  const fromInput = activeRange.fromDate;
  const toInput = activeRange.toDate;

  const { appliedStartDate, appliedEndDate, dateError } = useMemo(() => {
    const cleanFrom = fromInput.trim();
    const cleanTo = toInput.trim();
    if (cleanFrom && !ISO_DATE_INPUT_RE.test(cleanFrom)) {
      return {
        appliedStartDate: defaultFromDate,
        appliedEndDate: todayISO,
        dateError: 'Enter From date as YYYY-MM-DD (e.g. 2026-12-14).',
      };
    }
    if (cleanTo && !ISO_DATE_INPUT_RE.test(cleanTo)) {
      return {
        appliedStartDate: defaultFromDate,
        appliedEndDate: todayISO,
        dateError: 'Enter To date as YYYY-MM-DD (e.g. 2026-12-14).',
      };
    }
    if (cleanFrom && cleanTo && cleanFrom > cleanTo) {
      return {
        appliedStartDate: defaultFromDate,
        appliedEndDate: todayISO,
        dateError: 'From date cannot be later than To date.',
      };
    }
    return {
      appliedStartDate: cleanFrom || defaultFromDate,
      appliedEndDate: cleanTo || todayISO,
      dateError: null as string | null,
    };
  }, [defaultFromDate, fromInput, toInput, todayISO]);

  const monthStartISO = `${todayISO.slice(0, 7)}-01`;
  const monthPresetFrom =
    activeSemester?.startDate &&
    activeSemester.startDate <= todayISO &&
    monthStartISO < activeSemester.startDate
      ? activeSemester.startDate
      : monthStartISO;
  const rawLast7From = shiftISODate(todayISO, -6);
  const last7From =
    activeSemester?.startDate &&
    activeSemester.startDate <= todayISO &&
    rawLast7From < activeSemester.startDate
      ? activeSemester.startDate
      : rawLast7From;

  const updateRange = useCallback(
    (nextFrom: string, nextTo: string) => {
      setCustomRange({
        scopeKey: semesterScopeKey,
        fromDate: nextFrom,
        toDate: nextTo,
      });
    },
    [semesterScopeKey],
  );

  const pdfExport = useAttendancePdfExport({
    state,
    activeSemester,
    startDate: appliedStartDate,
    endDate: appliedEndDate,
  });
  const { report } = pdfExport;
  const overall = report.attendance.overall;
  const target = state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;

  if (!isHydrated) {
    return (
      <View style={[styles.center, { backgroundColor: p.background }]}>
        <Text style={{ color: p.textSecondary }}>Loading PDF report data…</Text>
      </View>
    );
  }

  if (storageError) {
    return (
      <View style={[styles.center, { backgroundColor: p.background }]}>
        <Text style={{ color: p.danger }}>Could not load attendance: {storageError}</Text>
      </View>
    );
  }

  if (!state.profile) {
    return (
      <View style={[styles.center, { backgroundColor: p.background }]}>
        <EmptyState
          icon="document-text-outline"
          title="Profile required"
          message="Complete your academic profile before exporting an attendance PDF."
        />
      </View>
    );
  }

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: p.background }}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <SectionTitle title="Report Period" />
        <Card style={{ gap: 10 }}>
          <Text style={[styles.caption, { color: p.textSecondary }]}>
            Choose From and To dates to include in your attendance PDF
          </Text>
          <View style={styles.dateRow}>
            <View style={styles.dateField}>
              <Text style={[styles.dateLabel, { color: p.textSecondary }]}>From Date</Text>
              <TextInput
                value={fromInput}
                onChangeText={(text) => updateRange(text, toInput)}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={p.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.dateInput,
                  {
                    backgroundColor: p.cardMuted,
                    borderColor: p.border,
                    color: p.text,
                  },
                ]}
              />
            </View>
            <View style={styles.dateField}>
              <Text style={[styles.dateLabel, { color: p.textSecondary }]}>To Date</Text>
              <TextInput
                value={toInput}
                onChangeText={(text) => updateRange(fromInput, text)}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={p.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.dateInput,
                  {
                    backgroundColor: p.cardMuted,
                    borderColor: p.border,
                    color: p.text,
                  },
                ]}
              />
            </View>
          </View>
          <View style={styles.presetRow}>
            <Chip
              label="Full Semester"
              selected={fromInput.trim() === defaultFromDate && toInput.trim() === todayISO}
              onPress={() => setCustomRange(null)}
            />
            <Chip
              label="Last 7 Days"
              selected={fromInput.trim() === last7From && toInput.trim() === todayISO}
              onPress={() => updateRange(last7From, todayISO)}
            />
            <Chip
              label="This Month"
              selected={fromInput.trim() === monthPresetFrom && toInput.trim() === todayISO}
              onPress={() => updateRange(monthPresetFrom, todayISO)}
            />
          </View>
          {dateError ? (
            <Text style={[styles.warning, { color: p.danger }]}>{dateError}</Text>
          ) : (
            <Text style={[styles.caption, { color: p.textMuted }]}>
              Included range: {report.reportPeriodLabel}
            </Text>
          )}
        </Card>

        <SectionTitle title="PDF Report Summary" />
        <Card style={{ gap: 12 }}>
          <View style={styles.summaryTop}>
            <View>
              <Text style={[styles.label, { color: p.textSecondary }]}>
                {pdfExport.selectedSemesterLabel}
              </Text>
              <Text
                style={[
                  styles.bigPercent,
                  {
                    color: !overall.hasEligibleSessions
                      ? p.text
                      : overall.isOnTrack
                        ? p.success
                        : p.danger,
                  },
                ]}
              >
                {overall.hasEligibleSessions ? `${overall.percentage.toFixed(1)}%` : '—'}
              </Text>
            </View>
            <Badge
              label={`${overall.presentCount}/${overall.totalEligibleSessions} present`}
              tone={overall.isOnTrack ? 'success' : 'danger'}
            />
          </View>
          <ProgressBar value={overall.percentage} target={target} height={10} />
          <View style={styles.miniGrid}>
            <StatChip title="Present" value={String(overall.presentCount)} />
            <StatChip title="Absent" value={String(overall.absentCount)} />
            <StatChip title="Cancelled" value={String(overall.cancelledCount)} />
            <StatChip title="Not Marked" value={String(overall.pendingCount)} />
          </View>
          <Text style={[styles.caption, { color: p.textSecondary }]}>
            {report.attendance.subjects.length} subject(s) · {report.sessions.length} class entry(s) ·{' '}
            {report.holidays.length} holiday(s)
          </Text>
        </Card>

        <View style={styles.reportActionRow}>
          <View style={{ flex: 1 }}>
            <ActionButton
              title={pdfExport.isGenerating ? 'Generating…' : 'Preview PDF'}
              icon="document-text-outline"
              variant="secondary"
              disabled={pdfExport.isGenerating || pdfExport.isSharing || Boolean(dateError)}
              onPress={() => void pdfExport.generatePdf(false)}
            />
          </View>
          <View style={{ flex: 1 }}>
            <ActionButton
              title={pdfExport.isSharing ? 'Preparing…' : 'Share PDF'}
              icon="share-outline"
              variant="primary"
              disabled={pdfExport.isGenerating || pdfExport.isSharing || Boolean(dateError)}
              onPress={() => void pdfExport.sharePdf(false)}
            />
          </View>
        </View>
        {pdfExport.message ? (
          <Text accessibilityLiveRegion="polite" style={[styles.message, { color: p.textSecondary }]}>
            {pdfExport.message}
          </Text>
        ) : null}
      </ScrollView>

      <AttendancePdfPreviewModal
        visible={pdfExport.isPreviewOpen}
        onClose={() => pdfExport.setIsPreviewOpen(false)}
        generatedPdf={pdfExport.generatedPdf}
        studentName={state.profile?.studentName}
        selectedSemesterLabel={pdfExport.selectedSemesterLabel}
        report={report}
        isGenerating={pdfExport.isGenerating}
        isSharing={pdfExport.isSharing}
        message={pdfExport.message}
        onPreviewPdf={() => void pdfExport.previewPdf()}
        onSavePdf={() => void pdfExport.savePdf()}
        onSharePdf={() => void pdfExport.sharePdf(false)}
        onRegeneratePdf={() => void pdfExport.generatePdf()}
      />
    </>
  );
}

function StatChip({ title, value }: { title: string; value: string }) {
  const p = useAppPalette();
  return (
    <View style={[styles.miniStat, { backgroundColor: p.cardMuted }]}>
      <Text style={[styles.miniVal, { color: p.text }]}>{value}</Text>
      <Text style={[styles.miniLabel, { color: p.textMuted }]}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 13, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  label: { fontSize: 13, fontWeight: '600' },
  bigPercent: { fontSize: 30, fontWeight: '800', marginTop: 2 },
  caption: { fontSize: 11, lineHeight: 17 },
  warning: { fontSize: 12, fontWeight: '800' },
  miniGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  miniStat: { flex: 1, minWidth: '20%', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 5, alignItems: 'center' },
  miniVal: { fontSize: 14, fontWeight: '800' },
  miniLabel: { fontSize: 10, fontWeight: '600', marginTop: 3, textAlign: 'center' },
  reportActionRow: { flexDirection: 'row', gap: 8 },
  dateRow: { flexDirection: 'row', gap: 8 },
  dateField: { flex: 1, gap: 4 },
  dateLabel: { fontSize: 11, fontWeight: '700' },
  dateInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13,
    fontWeight: '600',
  },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  message: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
});
