import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ActionButton, Badge } from '@/components/attend/UiPrimitives';
import { useAppPalette } from '@/constants/palette';
import { isTrustedGitHubReleaseUrl } from '@/services/githubReleaseUpdater';
import type { OtaUpdateState } from '@/services/updateManager';

export function UpdateAvailableModal({
  visible,
  otaUpdate,
  isSyncing,
  pendingCount,
  onUpdateNow,
  onApplyRestart,
  onCheckAgain,
  onLater,
}: {
  visible: boolean;
  otaUpdate: OtaUpdateState;
  isSyncing: boolean;
  pendingCount: number;
  onUpdateNow: () => void;
  onApplyRestart: () => void;
  onCheckAgain: () => void;
  onLater: () => void;
}) {
  const p = useAppPalette();
  const currentVersion = Constants.expoConfig?.version ?? '1.0.0';
  const isGitHubRelease = otaUpdate.source === 'github-release';
  const isBusy =
    otaUpdate.status === 'checking' || otaUpdate.status === 'downloading';

  const handleUpdateNowPress = () => {
    if (isGitHubRelease) {
      const targetUrl = otaUpdate.downloadUrl || otaUpdate.releaseUrl;
      if (!isTrustedGitHubReleaseUrl(targetUrl)) {
        Alert.alert(
          'Invalid Download Link',
          'The release URL could not be verified as an official AttendanceOS GitHub Release.',
        );
        return;
      }
      void Linking.openURL(targetUrl!).catch(() => {
        Alert.alert(
          'Could Not Open Download',
          'Please open GitHub Releases in your browser to download the latest APK.',
        );
      });
      return;
    }
    onUpdateNow();
  };

  const statusBadge =
    otaUpdate.status === 'ready'
      ? { label: 'Update Ready', tone: 'success' as const }
      : otaUpdate.status === 'downloading'
        ? { label: 'Downloading…', tone: 'primary' as const }
        : otaUpdate.status === 'checking'
          ? { label: 'Checking…', tone: 'primary' as const }
          : otaUpdate.status === 'available'
            ? { label: 'Update Available', tone: 'warning' as const }
            : otaUpdate.status === 'offline'
              ? { label: 'Offline', tone: 'warning' as const }
              : otaUpdate.status === 'error'
                ? { label: 'Download Failed', tone: 'danger' as const }
                : otaUpdate.status === 'unsupported'
                  ? { label: 'APK Only', tone: 'neutral' as const }
                  : { label: 'Up to Date', tone: 'success' as const };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onLater}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: p.card, borderColor: p.border },
          ]}
        >
          <View style={styles.header}>
            <View style={[styles.iconWrap, { backgroundColor: p.primarySoft }]}>
              <Ionicons
                name={
                  otaUpdate.status === 'ready'
                    ? 'checkmark-circle'
                    : 'sparkles-outline'
                }
                size={22}
                color={p.primary}
              />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.title, { color: p.text }]}>
                {otaUpdate.status === 'ready'
                  ? 'Update Ready to Apply'
                  : 'A New AttendanceOS Update Is Available!'}
              </Text>
              <Badge label={statusBadge.label} tone={statusBadge.tone} />
            </View>
            <Pressable onPress={onLater} hitSlop={8}>
              <Ionicons name="close" size={22} color={p.textMuted} />
            </Pressable>
          </View>

          <ScrollView
            style={{ maxHeight: 320 }}
            contentContainerStyle={{ gap: 10 }}
          >
            <View
              style={[
                styles.metaBox,
                { backgroundColor: p.cardMuted, borderColor: p.border },
              ]}
            >
              <View style={styles.metaRow}>
                <Text style={[styles.metaLabel, { color: p.textMuted }]}>
                  Current Version
                </Text>
                <Text style={[styles.metaValue, { color: p.text }]}>
                  v{currentVersion}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <Text style={[styles.metaLabel, { color: p.textMuted }]}>
                  Release
                </Text>
                <Text style={[styles.metaValue, { color: p.text }]}>
                  {otaUpdate.releaseNote.releaseLabel}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <Text style={[styles.metaLabel, { color: p.textMuted }]}>
                  Release Date
                </Text>
                <Text style={[styles.metaValue, { color: p.text }]}>
                  {otaUpdate.releaseNote.releaseDate}
                </Text>
              </View>
            </View>

            <View style={{ gap: 4 }}>
              <Text style={[styles.sectionLabel, { color: p.text }]}>
                What&apos;s New
              </Text>
              {otaUpdate.releaseNote.notes.map((line) => (
                <Text
                  key={line}
                  style={[styles.noteLine, { color: p.textSecondary }]}
                >
                  • {line}
                </Text>
              ))}
            </View>

            {isBusy ? (
              <View style={styles.busyRow}>
                <ActivityIndicator size="small" color={p.primary} />
                <Text style={[styles.noteLine, { color: p.textSecondary }]}>
                  {otaUpdate.status === 'downloading'
                    ? 'Downloading update safely in the background…'
                    : 'Checking for compatible AttendanceOS updates…'}
                </Text>
              </View>
            ) : null}

            {otaUpdate.status === 'ready' ? (
              <Text style={[styles.noteLine, { color: p.success }]}>
                Update downloaded and verified. Restart AttendanceOS to apply it.
                Your local attendance, timetable, and sync queue remain safe.
              </Text>
            ) : null}

            {otaUpdate.status === 'ready' && (isSyncing || pendingCount > 0) ? (
              <Text style={[styles.noteLine, { color: p.warning }]}>
                {isSyncing
                  ? 'Cloud Sync is currently uploading changes. Please wait a moment before restarting.'
                  : `${pendingCount} pending change(s) are safely stored on this device and will sync after restart.`}
              </Text>
            ) : null}

            {isGitHubRelease && otaUpdate.status === 'available' ? (
              <Text style={[styles.noteLine, { color: p.textSecondary }]}>
                Tap Update Now to download and install the new APK from GitHub Releases. Your local attendance and timetable data remain safe.
              </Text>
            ) : null}

            {otaUpdate.errorMessage ? (
              <Text style={[styles.noteLine, { color: p.danger }]}>
                {otaUpdate.errorMessage}
              </Text>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            {otaUpdate.status === 'ready' ? (
              <ActionButton
                title="Restart & Apply Update"
                icon="refresh-circle-outline"
                disabled={isSyncing}
                onPress={onApplyRestart}
              />
            ) : (
              <ActionButton
                title={
                  otaUpdate.status === 'downloading'
                    ? 'Downloading…'
                    : isGitHubRelease
                      ? 'Download Update (APK)'
                      : 'Update Now'
                }
                icon="cloud-download-outline"
                disabled={
                  isBusy ||
                  otaUpdate.status === 'up-to-date' ||
                  otaUpdate.status === 'unsupported'
                }
                onPress={handleUpdateNowPress}
              />
            )}

            <View style={styles.secondaryRow}>
              <ActionButton
                title="Check Again"
                icon="refresh-outline"
                variant="secondary"
                disabled={isBusy}
                style={{ flex: 1 }}
                onPress={onCheckAgain}
              />
              <ActionButton
                title="Later"
                variant="outline"
                style={{ flex: 1 }}
                onPress={onLater}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'center',
    padding: 18,
  },
  sheet: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 21,
  },
  metaBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  metaValue: {
    fontSize: 12,
    fontWeight: '700',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '800',
  },
  noteLine: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actions: {
    gap: 8,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
});
