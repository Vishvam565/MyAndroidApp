import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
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
import type { DayOfWeek, DetectedSessionType, ParsedTimetableRecord } from '@/types/domain';
import { validateTimetableRecords } from '@/utils/timetableValidation';

export default function TimetableImportScreen() {
  const p = useAppPalette();
  const router = useRouter();
  const { commitParsedTimetable } = useAttendance();

  const [rawText, setRawText] = useState('');
  const [records, setRecords] = useState<ParsedTimetableRecord[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [overallConfidence, setOverallConfidence] = useState<number>(0);
  const [replaceExisting, setReplaceExisting] = useState(false);

  const validation = useMemo(() => validateTimetableRecords(records), [records]);

  const handleParse = (inputText: string) => {
    const output = parseTimetableText(inputText);
    setRecords(output.records);
    setParseWarnings(output.warnings);
    setOverallConfidence(output.overallConfidence);
  };

  const updateRecord = (id: string, patch: Partial<ParsedTimetableRecord>) => {
    setRecords((prev) => prev.map((rec) => (rec.id === id ? { ...rec, ...patch } : rec)));
  };

  const removeRecord = (id: string) => {
    setRecords((prev) => prev.filter((rec) => rec.id !== id));
  };

  const handleCommit = () => {
    if (!validation.canConfirm) {
      Alert.alert(
        'Fix Validation Issues',
        validation.summaryErrors[0] ?? 'Resolve highlighted errors before saving.',
      );
      return;
    }

    commitParsedTimetable(records, replaceExisting);
    router.replace('/(tabs)/timetable');
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: p.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ flex: 1, backgroundColor: p.background }}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled">
        <Card style={{ gap: 10 }}>
          <Text style={[styles.title, { color: p.text }]}>Paste College Timetable Text</Text>
          <Text style={[styles.sub, { color: p.textSecondary }]}>
            Paste lines with day, time range, subject code/name, and room (e.g. &quot;Mon 09:00-10:00 CS301 Operating Systems Room LH-201&quot;).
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
              { backgroundColor: p.cardMuted, borderColor: p.border, color: p.text },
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

        {parseWarnings.length > 0 ? (
          <Card style={{ backgroundColor: p.warningSoft, borderColor: p.warning, gap: 4 }}>
            {parseWarnings.map((w, idx) => (
              <Text key={idx} style={{ color: p.text, fontSize: 12, fontWeight: '600' }}>
                • {w}
              </Text>
            ))}
          </Card>
        ) : null}

        {records.length > 0 ? (
          <>
            <SectionTitle
              title={`Parsed Slots (${records.length}) • ${overallConfidence}% Confidence`}
            />

            <Card style={styles.replaceRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.replaceTitle, { color: p.text }]}>Replace existing timetable</Text>
                <Text style={[styles.replaceSub, { color: p.textMuted }]}>
                  Turn off to append these slots to your current schedule
                </Text>
              </View>
              <Switch
                value={replaceExisting}
                onValueChange={setReplaceExisting}
                trackColor={{ false: p.border, true: p.primary }}
              />
            </Card>

            <View style={{ gap: 10 }}>
              {records.map((rec) => {
                const issue = validation.byRecordId[rec.id];
                const hasErr = (issue?.errors.length ?? 0) > 0;
                return (
                  <Card
                    key={rec.id}
                    style={{
                      gap: 10,
                      borderColor: hasErr ? p.danger : p.border,
                    }}>
                    <View style={styles.recHeader}>
                      <Badge
                        label={hasErr ? 'Needs Fix' : `${rec.confidence}% match`}
                        tone={hasErr ? 'danger' : 'success'}
                      />
                      <Pressable onPress={() => removeRecord(rec.id)} hitSlop={8}>
                        <Ionicons name="trash-outline" size={18} color={p.danger} />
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
                          onPress={() => updateRecord(rec.id, { dayOfWeek: d })}
                        />
                      ))}
                    </ScrollView>

                    <View style={styles.twoCol}>
                      <TextInput
                        value={rec.subjectCode ?? ''}
                        onChangeText={(v) => updateRecord(rec.id, { subjectCode: v })}
                        placeholder="Code"
                        placeholderTextColor={p.textMuted}
                        style={[
                          styles.input,
                          { flex: 0.4, backgroundColor: p.cardMuted, borderColor: p.border, color: p.text },
                        ]}
                      />
                      <TextInput
                        value={rec.subjectName ?? ''}
                        onChangeText={(v) => updateRecord(rec.id, { subjectName: v })}
                        placeholder="Subject Name *"
                        placeholderTextColor={p.textMuted}
                        style={[
                          styles.input,
                          { flex: 1, backgroundColor: p.cardMuted, borderColor: p.border, color: p.text },
                        ]}
                      />
                    </View>

                    <View style={styles.twoCol}>
                      <TextInput
                        value={rec.startTime ?? ''}
                        onChangeText={(v) => updateRecord(rec.id, { startTime: v })}
                        placeholder="Start HH:mm"
                        placeholderTextColor={p.textMuted}
                        style={[
                          styles.input,
                          { flex: 1, backgroundColor: p.cardMuted, borderColor: p.border, color: p.text },
                        ]}
                      />
                      <TextInput
                        value={rec.endTime ?? ''}
                        onChangeText={(v) => updateRecord(rec.id, { endTime: v })}
                        placeholder="End HH:mm"
                        placeholderTextColor={p.textMuted}
                        style={[
                          styles.input,
                          { flex: 1, backgroundColor: p.cardMuted, borderColor: p.border, color: p.text },
                        ]}
                      />
                      <TextInput
                        value={rec.room ?? ''}
                        onChangeText={(v) => updateRecord(rec.id, { room: v })}
                        placeholder="Room"
                        placeholderTextColor={p.textMuted}
                        style={[
                          styles.input,
                          { flex: 0.8, backgroundColor: p.cardMuted, borderColor: p.border, color: p.text },
                        ]}
                      />
                    </View>

                    {rec.sessionType === 'practical' || rec.batch ? (
                      <View style={styles.twoCol}>
                        <TextInput
                          value={rec.batch ?? ''}
                          onChangeText={(v) =>
                            updateRecord(rec.id, { batch: v.trim() ? v.toUpperCase() : null })
                          }
                          placeholder="Batch (e.g. P1 or 4P1)"
                          placeholderTextColor={p.textMuted}
                          autoCapitalize="characters"
                          style={[
                            styles.input,
                            { flex: 1, backgroundColor: p.cardMuted, borderColor: p.border, color: p.text },
                          ]}
                        />
                        <TextInput
                          value={rec.division ?? ''}
                          onChangeText={(v) =>
                            updateRecord(rec.id, { division: v.trim() ? v.toUpperCase() : null })
                          }
                          placeholder="Division (e.g. P)"
                          placeholderTextColor={p.textMuted}
                          autoCapitalize="characters"
                          style={[
                            styles.input,
                            { flex: 0.9, backgroundColor: p.cardMuted, borderColor: p.border, color: p.text },
                          ]}
                        />
                      </View>
                    ) : null}

                    <View style={styles.chipRow}>
                      {(['theory', 'practical', 'tutorial'] as DetectedSessionType[]).map((st) => (
                        <Chip
                          key={st}
                          label={st === 'theory' ? 'Theory' : st === 'practical' ? 'Practical' : 'Tutorial'}
                          selected={rec.sessionType === st}
                          onPress={() => updateRecord(rec.id, { sessionType: st })}
                        />
                      ))}
                    </View>

                    {hasErr ? (
                      <Text style={{ color: p.danger, fontSize: 12, fontWeight: '600' }}>
                        {issue?.errors.join(' ')}
                      </Text>
                    ) : null}
                  </Card>
                );
              })}
            </View>

            <ActionButton
              title={`Save ${records.length} Slots to Timetable`}
              icon="checkmark-circle"
              disabled={!validation.canConfirm}
              onPress={handleCommit}
            />
          </>
        ) : null}
      </ScrollView>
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
  replaceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  replaceTitle: { fontSize: 14, fontWeight: '700' },
  replaceSub: { fontSize: 12, marginTop: 2 },
  recHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chipRow: { flexDirection: 'row', gap: 8 },
  twoCol: { flexDirection: 'row', gap: 8 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
});
