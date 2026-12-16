import React, { useCallback, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AttendancePdfPreviewModal,
  useAttendancePdfExport,
} from '@/components/attend/AttendancePdfExportModal';
import {
  ActionButton,
  Card,
  Chip,
  EmptyState,
  SectionTitle,
} from '@/components/attend/UiPrimitives';
import { useAppPalette } from '@/constants/palette';
import { useAttendanceData } from '@/context/AttendanceContext';
import { shiftISODate } from '@/utils/date';

const ISO_DATE_INPUT_RE =
  /^\d{4}-(?:(?:01|03|05|07|08|10|12)-(?:0[1-9]|[12]\d|3[01])|(?:04|06|09|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-9]))$/;

export default function PdfReportScreen() {
  const p = useAppPalette();
  const insets = useSafeAreaInsets();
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
    todayISO,
    startDate: appliedStartDate,
    endDate: appliedEndDate,
  });
  const { report } = pdfExport;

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
        contentContainerStyle={[styles.container, { paddingBottom: Math.max(40, insets.bottom + 24) }]}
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
              Included range: {report.reportPeriodLabel} · {report.sessions.length} class entry(s)
            </Text>
          )}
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

const styles = StyleSheet.create({
  container: { padding: 16, gap: 13, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  caption: { fontSize: 11, lineHeight: 17 },
  warning: { fontSize: 12, fontWeight: '800' },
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
