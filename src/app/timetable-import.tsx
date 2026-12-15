import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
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
  SectionTitle,
} from '@/components/attend/UiPrimitives';
import { ORDERED_WEEKDAYS, WEEKDAY_SHORT } from '@/constants/app';
import { useAppPalette } from '@/constants/palette';
import { useAttendance } from '@/context/AttendanceContext';
import { parseTimetableText } from '@/services/timetableParser';
import type {
  DayOfWeek,
  DetectedSessionType,
  ISODateString,
  ParsedTimetableRecord,
  TimetableCommitMode,
} from '@/types/domain';
import { normalizeMultiBatchInput } from '@/utils/cohortFilters';
import { getTodayISODate } from '@/utils/date';
import { isValidIsoDateString } from '@/utils/holidayEngine';
import {
  checkCandidateRecordConflicts,
  validateTimetableRecords,
} from '@/utils/timetableValidation';
import { getLatestTimetableVersion } from '@/utils/timetableVersioning';

const SESSION_TYPE_OPTIONS: {
  value: DetectedSessionType;
  label: string;
}[] = [
  { value: 'theory', label: 'Theory' },
  { value: 'practical', label: 'Practical / Lab' },
  { value: 'tutorial', label: 'Tutorial' },
  { value: 'activity', label: 'Activity' },
];

function normalizeTime24Input(raw: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return raw.trim();
  return `${m[1]!.padStart(2, '0')}:${m[2]!}`;
}

function makeManualRecordId(): string {
  return `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function TimetableImportScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const { state, commitParsedTimetable } = useAttendance();
  const todayISO = useMemo(() => getTodayISODate(), []);

  const [rawText, setRawText] = useState('');
  const [records, setRecords] = useState<ParsedTimetableRecord[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [overallConfidence, setOverallConfidence] = useState<number>(0);

  const hasSavedTimetable = useMemo(
    () => state.slots.some((s) => !s.deletedAt),
    [state.slots],
  );
  const currentVersion = useMemo(
    () => getLatestTimetableVersion(state.slots),
    [state.slots],
  );

  const [commitMode, setCommitMode] = useState<TimetableCommitMode>('append');
  const [effectiveDate, setEffectiveDate] = useState<ISODateString>(todayISO);

  // Manual Add Class Modal State
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [insertAtIndex, setInsertAtIndex] = useState<number | null>(null);
  const [mCode, setMCode] = useState('');
  const [mName, setMName] = useState('');
  const [mDay, setMDay] = useState<DayOfWeek>(1);
  const [mStart, setMStart] = useState('09:00');
  const [mEnd, setMEnd] = useState('10:00');
  const [mRoom, setMRoom] = useState('');
  const [mDivision, setMDivision] = useState('');
  const [mBatch, setMBatch] = useState('');
  const [mType, setMType] = useState<DetectedSessionType>('theory');
  const [mError, setMError] = useState<string | null>(null);
  const [mConflictLines, setMConflictLines] = useState<string[]>([]);

  const effectiveCommitMode: TimetableCommitMode = hasSavedTimetable
    ? commitMode
    : 'append';

  const validation = useMemo(
    () =>
      validateTimetableRecords(records, {
        existingSlots: state.slots,
        subjects: state.subjects,
        commitMode: effectiveCommitMode,
        effectiveDate,
        referenceDateISO:
          effectiveCommitMode === 'revision' ? effectiveDate : todayISO,
      }),
    [records, state.slots, state.subjects, effectiveCommitMode, effectiveDate, todayISO],
  );

  const aiCount = useMemo(
    () => records.filter((r) => r.source !== 'manual').length,
    [records],
  );
  const manualCount = records.length - aiCount;

  const handleParse = (inputText: string) => {
    const output = parseTimetableText(inputText);
    const taggedAi = output.records.map((r) => ({ ...r, source: 'ai' as const }));
    const existingManual = records.filter((r) => r.source === 'manual');
    setRecords([...taggedAi, ...existingManual]);
    setParseWarnings(output.warnings);
    setOverallConfidence(output.overallConfidence);
  };

  const updateRecord = (id: string, patch: Partial<ParsedTimetableRecord>) => {
    setRecords((prev) =>
      prev.map((rec) => (rec.id === id ? { ...rec, ...patch } : rec)),
    );
  };

  const removeRecord = (id: string) => {
    setRecords((prev) => prev.filter((rec) => rec.id !== id));
  };

  const openAddClassModal = (atIndex: number | null) => {
    setInsertAtIndex(atIndex);
    setMCode('');
    setMName('');
    setMDay(1);
    setMStart('09:00');
    setMEnd('10:00');
    setMRoom('');
    setMDivision(state.profile?.division ?? '');
    setMBatch('');
    setMType('theory');
    setMError(null);
    setMConflictLines([]);
    setManualModalOpen(true);
  };

  const buildCandidateFromForm = (): ParsedTimetableRecord | null => {
    const cleanName = mName.trim();
    const cleanCode = mCode.trim().toUpperCase();
    if (!cleanName && !cleanCode) {
      setMError('Enter a subject code or subject name.');
      return null;
    }

    const startNorm = normalizeTime24Input(mStart);
    const endNorm = normalizeTime24Input(mEnd);
    const candidateName = cleanName || cleanCode;
    const candidateCode = cleanCode || cleanName.slice(0, 6).toUpperCase();
    const cleanDiv = mDivision.trim().toUpperCase() || null;
    const normalizedBatch = mBatch.trim()
      ? normalizeMultiBatchInput(mBatch) ?? mBatch.trim().toUpperCase()
      : null;

    const candidate: ParsedTimetableRecord = {
      id: makeManualRecordId(),
      rawText: `Manual: ${WEEKDAY_SHORT[mDay]} ${startNorm}-${endNorm} ${candidateCode} ${candidateName}`,
      dayOfWeek: mDay,
      startTime: startNorm,
      endTime: endNorm,
      subjectCode: candidateCode,
      subjectName: candidateName,
      room: mRoom.trim() || null,
      faculty: null,
      division: cleanDiv,
      batch: normalizedBatch,
      sessionType: mType,
      confidence: 100,
      warnings: [],
      needsReview: false,
      source: 'manual',
    };

    const singleCheck = validateTimetableRecords([candidate]);
    const issue = singleCheck.byRecordId[candidate.id];
    if (issue && issue.errors.length > 0) {
      setMError(issue.errors[0] ?? 'Please fix invalid time or field values.');
      return null;
    }

    setMError(null);
    return candidate;
  };

  const insertCandidateRecord = (candidate: ParsedTimetableRecord) => {
    setRecords((prev) => {
      if (
        insertAtIndex === null ||
        insertAtIndex < 0 ||
        insertAtIndex >= prev.length
      ) {
        return [...prev, candidate];
      }
      const next = [...prev];
      next.splice(insertAtIndex, 0, candidate);
      return next;
    });
    setManualModalOpen(false);
    setMConflictLines([]);
    setMError(null);
  };

  const handleSaveManualClass = (forceAddToReview = false) => {
    const candidate = buildCandidateFromForm();
    if (!candidate) return;

    const conflicts = checkCandidateRecordConflicts(candidate, records, {
      existingSlots: state.slots,
      subjects: state.subjects,
      commitMode: effectiveCommitMode,
      referenceDateISO:
        effectiveCommitMode === 'revision' ? effectiveDate : todayISO,
    });

    if (conflicts.hasConflict && !forceAddToReview) {
      const combined = [
        ...conflicts.duplicates,
        ...conflicts.overlaps,
        ...conflicts.savedConflicts,
      ];
      setMConflictLines(combined);
      return;
    }

    insertCandidateRecord(candidate);
  };

  const executeCommit = () => {
    commitParsedTimetable(records, {
      mode: effectiveCommitMode,
      effectiveDate:
        effectiveCommitMode === 'revision' ? effectiveDate.trim() : undefined,
    });
    router.replace('/(tabs)/timetable');
  };

  const handleCommit = () => {
    if (!validation.canConfirm) {
      Alert.alert(
        'Fix Validation Issues',
        validation.summaryErrors[0] ??
          'Resolve highlighted errors before saving.',
      );
      return;
    }

    if (validation.existingConflictCount > 0 && effectiveCommitMode === 'append') {
      Alert.alert(
        'Conflicts With Saved Timetable',
        `${validation.existingConflictCount} class${validation.existingConflictCount === 1 ? '' : 'es'} overlap or match already-saved timetable entries. Review them or continue saving anyway.`,
        [
          { text: 'Review', style: 'cancel' },
          { text: 'Save Anyway', onPress: executeCommit },
        ],
      );
      return;
    }

    executeCommit();
  };

  const listHeaderTitle = useMemo(() => {
    if (aiCount > 0 && manualCount > 0) {
      return `Timetable Classes (${records.length}) • ${aiCount} AI (${overallConfidence}%) • ${manualCount} Manual`;
    }
    if (manualCount > 0 && aiCount === 0) {
      return `Manual Classes (${manualCount})`;
    }
    return `Parsed Slots (${records.length}) • ${overallConfidence}% Confidence`;
  }, [records.length, aiCount, manualCount, overallConfidence]);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: p.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ flex: 1, backgroundColor: p.background }}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled">
        <Card style={{ gap: 10 }}>
          <Text style={[styles.title, { color: p.text }]}>
            Paste College Timetable Text
          </Text>
          <Text style={[styles.sub, { color: p.textSecondary }]}>
            Paste lines with day, time range, subject code/name, and room (e.g.
            &quot;Mon 09:00-10:00 CS301 Operating Systems Room LH-201&quot;).
          </Text>

          <TextInput
            value={rawText}
            onChangeText={setRawText}
            multiline
            numberOfLines={6}
            placeholder="Paste timetable text here..."
            placeholderTextColor={p.textMuted}
            style={[
              styles.textArea,
              {
                backgroundColor: p.cardMuted,
                borderColor: p.border,
                color: p.text,
              },
            ]}
          />

          <View style={styles.btnRow}>
            <ActionButton
              title="Parse Schedule"
              icon="search-outline"
              onPress={() => handleParse(rawText)}
              style={{ flex: 1 }}
            />
          </View>
        </Card>

        {records.length === 0 ? (
          <ActionButton
            title="+ Add Class"
            icon="add-circle-outline"
            variant="secondary"
            onPress={() => openAddClassModal(null)}
          />
        ) : null}

        {parseWarnings.length > 0 ? (
          <Card
            style={{
              backgroundColor: p.warningSoft,
              borderColor: p.warning,
              gap: 4,
            }}>
            {parseWarnings.map((w, idx) => (
              <Text
                key={idx}
                style={{ color: p.text, fontSize: 12, fontWeight: '600' }}>
                • {w}
              </Text>
            ))}
          </Card>
        ) : null}

        {records.length > 0 ? (
          <>
            <SectionTitle title={listHeaderTitle} />

            {hasSavedTimetable ? (
              <Card style={{ gap: 10 }}>
                <Text style={[styles.replaceTitle, { color: p.text }]}>
                  Timetable Version & Save Mode
                </Text>
                <View style={styles.modeGrid}>
                  <View style={styles.modeRowTop}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setCommitMode('append')}
                      style={[
                        styles.modeBtnHalf,
                        {
                          backgroundColor:
                            commitMode === 'append' ? p.primary : p.cardMuted,
                          borderColor:
                            commitMode === 'append' ? p.primary : p.border,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.modeBtnText,
                          {
                            color:
                              commitMode === 'append'
                                ? p.accentText
                                : p.textSecondary,
                          },
                        ]}>
                        Add to Current
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setCommitMode('replace')}
                      style={[
                        styles.modeBtnHalf,
                        {
                          backgroundColor:
                            commitMode === 'replace' ? p.primary : p.cardMuted,
                          borderColor:
                            commitMode === 'replace' ? p.primary : p.border,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.modeBtnText,
                          {
                            color:
                              commitMode === 'replace'
                                ? p.accentText
                                : p.textSecondary,
                          },
                        ]}>
                        Replace Current
                      </Text>
                    </Pressable>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setCommitMode('revision')}
                    style={[
                      styles.modeBtnFull,
                      {
                        backgroundColor:
                          commitMode === 'revision' ? p.primary : p.cardMuted,
                        borderColor:
                          commitMode === 'revision' ? p.primary : p.border,
                      },
                    ]}>
                    <Ionicons
                      name="git-branch-outline"
                      size={15}
                      color={
                        commitMode === 'revision'
                          ? p.accentText
                          : p.textSecondary
                      }
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.modeBtnText,
                        {
                          color:
                            commitMode === 'revision'
                              ? p.accentText
                              : p.textSecondary,
                        },
                      ]}>
                      New Version (v{currentVersion + 1})
                    </Text>
                  </Pressable>
                </View>

                {commitMode === 'revision' ? (
                  <View style={{ gap: 8 }}>
                    <Text style={[styles.replaceSub, { color: p.textSecondary }]}>
                      Effective Date (YYYY-MM-DD)
                    </Text>
                    <View style={styles.twoCol}>
                      <TextInput
                        value={effectiveDate}
                        onChangeText={setEffectiveDate}
                        placeholder="YYYY-MM-DD"
                        placeholderTextColor={p.textMuted}
                        style={[
                          styles.input,
                          {
                            flex: 1,
                            backgroundColor: p.cardMuted,
                            borderColor: isValidIsoDateString(
                              effectiveDate.trim(),
                            )
                              ? p.border
                              : p.danger,
                            color: p.text,
                          },
                        ]}
                      />
                      <Chip
                        label="Today"
                        selected={effectiveDate === todayISO}
                        onPress={() => setEffectiveDate(todayISO)}
                      />
                    </View>
                    <Text style={[styles.helperNote, { color: p.textMuted }]}>
                      Previous timetable v{currentVersion} remains preserved for
                      dates before {effectiveDate || 'the effective date'}.
                      Historical attendance records will not be modified.
                    </Text>
                  </View>
                ) : (
                  <Text style={[styles.helperNote, { color: p.textMuted }]}>
                    {commitMode === 'replace'
                      ? 'Updates your active draft slots while preserving older versions and past attendance records.'
                      : 'Appends these classes alongside your existing timetable without removing saved slots.'}
                  </Text>
                )}
              </Card>
            ) : null}

            <View style={{ gap: 10 }}>
              {records.map((rec, idx) => {
                const issue = validation.byRecordId[rec.id];
                const hasErr = (issue?.errors.length ?? 0) > 0;
                const hasWarn = (issue?.warnings.length ?? 0) > 0;
                const isManual = rec.source === 'manual';

                return (
                  <React.Fragment key={rec.id}>
                    <Card
                      style={{
                        gap: 10,
                        borderColor: hasErr
                          ? p.danger
                          : hasWarn
                            ? p.warning
                            : p.border,
                      }}>
                      <View style={styles.recHeader}>
                        <View style={styles.badgeRow}>
                          {hasErr ? (
                            <Badge label="Needs Fix" tone="danger" />
                          ) : null}
                          {isManual ? (
                            <Badge label="Manually added" tone="primary" />
                          ) : !hasErr ? (
                            <Badge
                              label={`${rec.confidence}% match`}
                              tone="success"
                            />
                          ) : null}
                        </View>
                        <Pressable
                          onPress={() => removeRecord(rec.id)}
                          hitSlop={8}>
                          <Ionicons
                            name="trash-outline"
                            size={18}
                            color={p.danger}
                          />
                        </Pressable>
                      </View>

                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.chipRow}>
                        {ORDERED_WEEKDAYS.map((d: DayOfWeek) => (
                          <Chip
                            key={d}
                            label={WEEKDAY_SHORT[d]}
                            selected={rec.dayOfWeek === d}
                            onPress={() =>
                              updateRecord(rec.id, { dayOfWeek: d })
                            }
                          />
                        ))}
                      </ScrollView>

                      <View style={styles.twoCol}>
                        <TextInput
                          value={rec.subjectCode ?? ''}
                          onChangeText={(v) =>
                            updateRecord(rec.id, { subjectCode: v.toUpperCase() })
                          }
                          placeholder="Code"
                          placeholderTextColor={p.textMuted}
                          autoCapitalize="characters"
                          style={[
                            styles.input,
                            {
                              flex: 0.42,
                              backgroundColor: p.cardMuted,
                              borderColor: p.border,
                              color: p.text,
                            },
                          ]}
                        />
                        <TextInput
                          value={rec.subjectName ?? ''}
                          onChangeText={(v) =>
                            updateRecord(rec.id, { subjectName: v })
                          }
                          placeholder="Subject Name *"
                          placeholderTextColor={p.textMuted}
                          style={[
                            styles.input,
                            {
                              flex: 1,
                              backgroundColor: p.cardMuted,
                              borderColor: p.border,
                              color: p.text,
                            },
                          ]}
                        />
                      </View>

                      <View style={styles.twoCol}>
                        <TextInput
                          value={rec.startTime ?? ''}
                          onChangeText={(v) =>
                            updateRecord(rec.id, { startTime: v })
                          }
                          onBlur={() =>
                            updateRecord(rec.id, {
                              startTime: normalizeTime24Input(
                                rec.startTime ?? '',
                              ),
                            })
                          }
                          placeholder="Start HH:mm"
                          placeholderTextColor={p.textMuted}
                          style={[
                            styles.input,
                            {
                              flex: 1,
                              backgroundColor: p.cardMuted,
                              borderColor: p.border,
                              color: p.text,
                            },
                          ]}
                        />
                        <TextInput
                          value={rec.endTime ?? ''}
                          onChangeText={(v) =>
                            updateRecord(rec.id, { endTime: v })
                          }
                          onBlur={() =>
                            updateRecord(rec.id, {
                              endTime: normalizeTime24Input(rec.endTime ?? ''),
                            })
                          }
                          placeholder="End HH:mm"
                          placeholderTextColor={p.textMuted}
                          style={[
                            styles.input,
                            {
                              flex: 1,
                              backgroundColor: p.cardMuted,
                              borderColor: p.border,
                              color: p.text,
                            },
                          ]}
                        />
                        <TextInput
                          value={rec.room ?? ''}
                          onChangeText={(v) =>
                            updateRecord(rec.id, { room: v || null })
                          }
                          placeholder="Room"
                          placeholderTextColor={p.textMuted}
                          style={[
                            styles.input,
                            {
                              flex: 0.85,
                              backgroundColor: p.cardMuted,
                              borderColor: p.border,
                              color: p.text,
                            },
                          ]}
                        />
                      </View>

                      <View style={styles.twoCol}>
                        <TextInput
                          value={rec.division ?? ''}
                          onChangeText={(v) =>
                            updateRecord(rec.id, {
                              division: v.trim() ? v.toUpperCase() : null,
                            })
                          }
                          placeholder="Division (e.g. P)"
                          placeholderTextColor={p.textMuted}
                          autoCapitalize="characters"
                          style={[
                            styles.input,
                            {
                              flex: 0.85,
                              backgroundColor: p.cardMuted,
                              borderColor: p.border,
                              color: p.text,
                            },
                          ]}
                        />
                        <TextInput
                          value={rec.batch ?? ''}
                          onChangeText={(v) =>
                            updateRecord(rec.id, {
                              batch: v.trim() ? v.toUpperCase() : null,
                            })
                          }
                          placeholder={
                            rec.sessionType === 'practical'
                              ? 'Batch (e.g. P1/P2)'
                              : 'Batch (optional)'
                          }
                          placeholderTextColor={p.textMuted}
                          autoCapitalize="characters"
                          style={[
                            styles.input,
                            {
                              flex: 1,
                              backgroundColor: p.cardMuted,
                              borderColor: p.border,
                              color: p.text,
                            },
                          ]}
                        />
                      </View>

                      <View style={styles.chipRowWrap}>
                        {SESSION_TYPE_OPTIONS.map((opt) => (
                          <Chip
                            key={opt.value}
                            label={opt.label}
                            selected={rec.sessionType === opt.value}
                            onPress={() =>
                              updateRecord(rec.id, { sessionType: opt.value })
                            }
                          />
                        ))}
                      </View>

                      {hasErr || hasWarn ? (
                        <View
                          style={[
                            styles.conflictBox,
                            {
                              backgroundColor: hasErr
                                ? p.dangerSoft
                                : p.warningSoft,
                              borderColor: hasErr ? p.danger : p.warning,
                            },
                          ]}>
                          {issue?.errors.map((err, eIdx) => (
                            <Text
                              key={`e-${eIdx}`}
                              style={{
                                color: p.danger,
                                fontSize: 12,
                                fontWeight: '700',
                              }}>
                              • {err}
                            </Text>
                          ))}
                          {issue?.conflictDetails.map((det, dIdx) => (
                            <Text
                              key={`d-${dIdx}`}
                              style={{
                                color: p.text,
                                fontSize: 12,
                                fontWeight: '500',
                              }}>
                              {det}
                            </Text>
                          ))}
                          {!issue?.conflictDetails.length &&
                          issue?.warnings.map((w, wIdx) => (
                            <Text
                              key={`w-${wIdx}`}
                              style={{
                                color: p.text,
                                fontSize: 12,
                                fontWeight: '600',
                              }}>
                              • {w}
                            </Text>
                          ))}
                        </View>
                      ) : null}
                    </Card>

                    {idx < records.length - 1 ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => openAddClassModal(idx + 1)}
                        style={({ pressed }) => [
                          styles.betweenAddBtn,
                          {
                            borderColor: p.border,
                            backgroundColor: pressed ? p.cardMuted : p.card,
                          },
                        ]}>
                        <Ionicons
                          name="add-circle-outline"
                          size={16}
                          color={p.primary}
                        />
                        <Text
                          style={[
                            styles.betweenAddText,
                            { color: p.primary },
                          ]}>
                          + Add Class
                        </Text>
                      </Pressable>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </View>

            <ActionButton
              title="+ Add Class"
              icon="add-circle-outline"
              variant="secondary"
              onPress={() => openAddClassModal(null)}
            />

            {validation.summaryErrors.length > 0 ? (
              <Card
                style={{
                  backgroundColor: p.dangerSoft,
                  borderColor: p.danger,
                  gap: 4,
                }}>
                {validation.summaryErrors.map((err, idx) => (
                  <Text
                    key={idx}
                    style={{ color: p.danger, fontSize: 12, fontWeight: '700' }}>
                    • {err}
                  </Text>
                ))}
              </Card>
            ) : null}

            <ActionButton
              title={`Save ${records.length} Slot${records.length === 1 ? '' : 's'} to Timetable`}
              icon="checkmark-circle"
              disabled={!validation.canConfirm}
              onPress={handleCommit}
            />
          </>
        ) : null}
      </ScrollView>

      {/* Manual Class Entry Modal */}
      <Modal
        visible={manualModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setManualModalOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.modalBackdrop, { backgroundColor: 'rgba(0,0,0,0.5)' }]}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: p.card, borderColor: p.border },
            ]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: p.text }]}>
                Add Class Manually
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setManualModalOpen(false)}
                hitSlop={10}>
                <Ionicons name="close" size={22} color={p.textMuted} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={{ gap: 10 }}
              keyboardShouldPersistTaps="handled">
              <Text style={[styles.fieldLabel, { color: p.textSecondary }]}>
                Class Type
              </Text>
              <View style={styles.chipRowWrap}>
                {SESSION_TYPE_OPTIONS.map((opt) => (
                  <Chip
                    key={opt.value}
                    label={opt.label}
                    selected={mType === opt.value}
                    onPress={() => {
                      setMType(opt.value);
                      setMConflictLines([]);
                    }}
                  />
                ))}
              </View>

              <Text style={[styles.fieldLabel, { color: p.textSecondary }]}>
                Day of Week
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}>
                {ORDERED_WEEKDAYS.map((d) => (
                  <Chip
                    key={d}
                    label={WEEKDAY_SHORT[d]}
                    selected={mDay === d}
                    onPress={() => {
                      setMDay(d);
                      setMConflictLines([]);
                    }}
                  />
                ))}
              </ScrollView>

              <View style={styles.twoCol}>
                <TextInput
                  value={mCode}
                  onChangeText={(v) => {
                    setMCode(v.toUpperCase());
                    setMConflictLines([]);
                  }}
                  placeholder="Code (e.g. CS301)"
                  placeholderTextColor={p.textMuted}
                  autoCapitalize="characters"
                  style={[
                    styles.input,
                    {
                      flex: 0.45,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
                <TextInput
                  value={mName}
                  onChangeText={(v) => {
                    setMName(v);
                    setMConflictLines([]);
                  }}
                  placeholder="Subject Name *"
                  placeholderTextColor={p.textMuted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
              </View>

              <View style={styles.twoCol}>
                <TextInput
                  value={mStart}
                  onChangeText={(v) => {
                    setMStart(v);
                    setMConflictLines([]);
                  }}
                  placeholder="Start HH:mm"
                  placeholderTextColor={p.textMuted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
                <TextInput
                  value={mEnd}
                  onChangeText={(v) => {
                    setMEnd(v);
                    setMConflictLines([]);
                  }}
                  placeholder="End HH:mm"
                  placeholderTextColor={p.textMuted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
                <TextInput
                  value={mRoom}
                  onChangeText={setMRoom}
                  placeholder="Room (opt.)"
                  placeholderTextColor={p.textMuted}
                  style={[
                    styles.input,
                    {
                      flex: 0.85,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
              </View>

              <View style={styles.twoCol}>
                <TextInput
                  value={mDivision}
                  onChangeText={(v) => {
                    setMDivision(v.toUpperCase());
                    setMConflictLines([]);
                  }}
                  placeholder="Division (e.g. P)"
                  placeholderTextColor={p.textMuted}
                  autoCapitalize="characters"
                  style={[
                    styles.input,
                    {
                      flex: 0.85,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
                <TextInput
                  value={mBatch}
                  onChangeText={(v) => {
                    setMBatch(v.toUpperCase());
                    setMConflictLines([]);
                  }}
                  placeholder={
                    mType === 'practical'
                      ? 'Batches (e.g. P1, P2)'
                      : 'Batch (optional)'
                  }
                  placeholderTextColor={p.textMuted}
                  autoCapitalize="characters"
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: p.cardMuted,
                      borderColor: p.border,
                      color: p.text,
                    },
                  ]}
                />
              </View>

              {mType === 'practical' ? (
                <Text style={[styles.helperNote, { color: p.textMuted }]}>
                  Separate multiple practical batches with comma or slash (e.g.
                  &quot;4P1, 4P2&quot; or &quot;P1/P2&quot;). Separate labs in
                  different batches can share the same time.
                </Text>
              ) : null}

              {mError ? (
                <Text
                  style={{ color: p.danger, fontSize: 12, fontWeight: '700' }}>
                  {mError}
                </Text>
              ) : null}

              {mConflictLines.length > 0 ? (
                <Card
                  style={{
                    backgroundColor: p.warningSoft,
                    borderColor: p.warning,
                    gap: 6,
                  }}>
                  <Text
                    style={{
                      color: p.text,
                      fontSize: 13,
                      fontWeight: '700',
                    }}>
                    Schedule Conflict Detected
                  </Text>
                  {mConflictLines.map((line, i) => (
                    <Text
                      key={i}
                      style={{
                        color: p.text,
                        fontSize: 12,
                        fontWeight: '500',
                      }}>
                      • {line}
                    </Text>
                  ))}
                  <ActionButton
                    title="Add Anyway to Review"
                    icon="warning-outline"
                    variant="secondary"
                    onPress={() => handleSaveManualClass(true)}
                  />
                </Card>
              ) : null}

              <View style={styles.twoCol}>
                <ActionButton
                  title="Cancel"
                  variant="outline"
                  onPress={() => setManualModalOpen(false)}
                  style={{ flex: 0.7 }}
                />
                <ActionButton
                  title="Save Class"
                  icon="checkmark"
                  onPress={() => handleSaveManualClass(false)}
                  style={{ flex: 1 }}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 44 },
  title: { fontSize: 17, fontWeight: '800' },
  sub: { fontSize: 13, lineHeight: 18 },
  textArea: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    minHeight: 130,
    textAlignVertical: 'top',
    fontSize: 13,
  },
  btnRow: { flexDirection: 'row', gap: 10 },
  replaceTitle: { fontSize: 14, fontWeight: '700' },
  replaceSub: { fontSize: 12, marginTop: 2 },
  modeGrid: { gap: 8 },
  modeRowTop: { flexDirection: 'row', gap: 8 },
  modeBtnHalf: {
    flex: 1,
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeBtnFull: {
    width: '100%',
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  modeBtnText: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  helperNote: { fontSize: 12, lineHeight: 17 },
  recHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  chipRow: { flexDirection: 'row', gap: 8 },
  chipRowWrap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  twoCol: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  conflictBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 3,
  },
  betweenAddBtn: {
    width: '100%',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  betweenAddText: {
    fontSize: 13,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: 12,
  },
  modalCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    maxHeight: '90%',
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
});
