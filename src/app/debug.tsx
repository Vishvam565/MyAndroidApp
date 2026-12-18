import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionButton,
  Card,
  SectionTitle,
} from '@/components/attend/UiPrimitives';
import {
  FIREBASE_CONFIG,
  runStartupSelfCheck,
  type BackendSelfCheckReport,
} from '@/config';
import { useAppPalette } from '@/constants/palette';
import {
  useAttendanceData,
  useAttendanceSync,
} from '@/context/AttendanceContext';

export default function DebugDiagnosticsScreen() {
  const p = useAppPalette();
  const insets = useSafeAreaInsets();
  const { state } = useAttendanceData();
  const { syncStatus } = useAttendanceSync();
  const [report, setReport] = useState<BackendSelfCheckReport | null>(null);
  const [checking, setChecking] = useState(false);

  const runCheck = async () => {
    setChecking(true);
    try {
      const res = await runStartupSelfCheck();
      setReport(res);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    let active = true;
    void runStartupSelfCheck().then((res) => {
      if (active) setReport(res);
    });
    return () => {
      active = false;
    };
  }, []);

  const subjectCount = state.subjects.filter((s) => !s.deletedAt).length;
  const slotCount = state.slots.filter((s) => !s.deletedAt).length;

  const rows: { label: string; value: string }[] = [
    { label: 'Firebase Project ID', value: FIREBASE_CONFIG.projectId || 'missing' },
    { label: 'Signed-in User ID', value: syncStatus.userId ?? 'not-signed-in' },
    {
      label: 'Connection Status',
      value: `${syncStatus.isOnline ? 'Online' : 'Offline'} (${syncStatus.status})`,
    },
    { label: 'Firestore Read Ping', value: report?.firestoreReadPing ?? 'checking…' },
    { label: 'App Version', value: Constants.expoConfig?.version ?? 'unknown' },
    { label: 'Runtime Version', value: Updates.runtimeVersion || 'expo-go' },
    { label: 'Update ID', value: Updates.updateId || 'embedded' },
    { label: 'Channel', value: Updates.channel || 'dev' },
    {
      label: 'Last Sync Result',
      value: `${syncStatus.status} • ${syncStatus.pendingCount} pending • ${syncStatus.failedPermanentCount} failed • ${syncStatus.conflictsResolved} merged${syncStatus.lastSyncedAt ? ` (${syncStatus.lastSyncedAt})` : ''}`,
    },
    { label: 'Last Error', value: syncStatus.lastError || 'none' },
    { label: 'Timetable Subjects Loaded', value: String(subjectCount) },
    { label: 'Timetable Slots Loaded', value: String(slotCount) },
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={[
        styles.container,
        { paddingBottom: Math.max(32, insets.bottom + 20) },
      ]}
    >
      <SectionTitle title="Runtime & Backend Diagnostics" />
      <Card style={{ gap: 10 }}>
        {rows.map((row) => (
          <View
            key={row.label}
            style={[styles.row, { borderBottomColor: p.border }]}
          >
            <Text style={[styles.label, { color: p.textSecondary }]}>
              {row.label}
            </Text>
            <Text style={[styles.value, { color: p.text }]} selectable>
              {row.value}
            </Text>
          </View>
        ))}
      </Card>
      <ActionButton
        title={checking ? 'Running Check…' : 'Re-run Connectivity Check'}
        icon="refresh-outline"
        variant="secondary"
        disabled={checking}
        onPress={() => void runCheck()}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    paddingBottom: 8,
  },
  label: { fontSize: 12, fontWeight: '600', flex: 1 },
  value: { fontSize: 12, fontWeight: '700', flex: 1, textAlign: 'right' },
});
