import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ActionButton, Badge, Card, SectionTitle } from '@/components/attend/UiPrimitives';
import { useAppPalette } from '@/constants/palette';
import { getInstallDeviceId } from '@/services/localDb';
import type {
  AttendanceRecord,
  ConflictResolutionBackup,
  RecordConflictItem,
  Semester,
  SlotType,
  Subject,
  TimetableSlot,
} from '@/types/domain';

interface ConflictReviewSectionProps {
  conflicts: readonly RecordConflictItem[];
  conflictBackups: readonly ConflictResolutionBackup[];
  subjects: readonly Subject[];
  slots: readonly TimetableSlot[];
  semesters: readonly Semester[];
  isOnline: boolean;
  isResolvingGlobally: boolean;
  onResolve: (
    recordKey: string,
    choice: 'local' | 'remote',
  ) => Promise<{ ok: boolean; error?: string }>;
}

function formatTimestamp(iso?: string): string {
  if (!iso) return 'Unknown time';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatSlotType(slotType?: SlotType): string {
  if (slotType === 'lab') return 'Practical / Lab';
  if (slotType === 'tutorial') return 'Tutorial';
  if (slotType === 'activity') return 'Activity';
  return 'Theory';
}

function formatStatusLabel(rec: AttendanceRecord): string {
  if (rec.deletedAt) return `${rec.status} (Soft-Deleted)`;
  if (rec.status === 'NOT_MARKED') return 'Not Marked';
  return rec.status;
}

function statusTone(rec: AttendanceRecord): 'success' | 'danger' | 'warning' | 'neutral' {
  if (rec.deletedAt || rec.status === 'CANCELLED') return 'neutral';
  if (rec.status === 'PRESENT') return 'success';
  if (rec.status === 'ABSENT') return 'danger';
  return 'warning';
}

function formatDeviceSource(deviceId: string | undefined, localDeviceId: string | null): string {
  if (!deviceId) return 'Unknown device';
  const shortId = deviceId.length > 14 ? `${deviceId.slice(0, 14)}…` : deviceId;
  if (localDeviceId && deviceId === localDeviceId) {
    return `This Device (${shortId})`;
  }
  return `Other Device (${shortId})`;
}

export function ConflictReviewSection({
  conflicts,
  conflictBackups,
  subjects,
  slots,
  semesters,
  isOnline,
  isResolvingGlobally,
  onResolve,
}: ConflictReviewSectionProps) {
  const p = useAppPalette();
  const [localDeviceId, setLocalDeviceId] = useState<string | null>(null);
  const [reviewState, setReviewState] = useState<{
    conflict: RecordConflictItem;
    selectedChoice: 'local' | 'remote';
  } | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);

  useEffect(() => {
    void getInstallDeviceId()
      .then((id) => setLocalDeviceId(id))
      .catch(() => {});
  }, []);

  if (conflicts.length === 0 && conflictBackups.length === 0) {
    return null;
  }

  const getMetadata = (conflict: RecordConflictItem) => {
    const slot = slots.find((s) => s.id === conflict.slotId);
    const subject = subjects.find((s) => s.id === conflict.subjectId);
    const semesterId =
      conflict.semesterId ||
      conflict.localRecord.semesterId ||
      conflict.remoteRecord.semesterId ||
      slot?.semesterId;
    const semester = semesters.find((s) => s.id === semesterId);

    const subjectName =
      subject?.name ||
      conflict.subjectName ||
      conflict.localRecord.subjectName ||
      conflict.remoteRecord.subjectName ||
      'Attendance Session';
    const subjectCode =
      subject?.code ||
      conflict.subjectCode ||
      conflict.localRecord.subjectCode ||
      conflict.remoteRecord.subjectCode ||
      '';
    const startTime =
      conflict.localRecord.startTime || conflict.remoteRecord.startTime || slot?.startTime || '';
    const endTime =
      conflict.localRecord.endTime || conflict.remoteRecord.endTime || slot?.endTime || '';
    const slotType =
      conflict.localRecord.slotType || conflict.remoteRecord.slotType || slot?.slotType;

    return {
      subjectName,
      subjectCode,
      classTime: startTime && endTime ? `${startTime} – ${endTime}` : 'Time not recorded',
      semesterName: semester?.name || semesterId || 'Active Semester',
      sessionTypeLabel: formatSlotType(slotType),
    };
  };

  const openConfirmModal = (conflict: RecordConflictItem, selectedChoice: 'local' | 'remote') => {
    setResolveError(null);
    setReviewState({ conflict, selectedChoice });
  };

  const handleConfirmResolve = async () => {
    if (!reviewState || submittingKey || isResolvingGlobally) return;
    const { conflict, selectedChoice } = reviewState;
    setSubmittingKey(conflict.recordKey);
    setResolveError(null);

    const res = await onResolve(conflict.recordKey, selectedChoice);
    setSubmittingKey(null);
    if (res.ok) {
      setReviewState(null);
    } else {
      setResolveError(
        res.error ||
          'Cloud verification failed. Both Local and Cloud versions remain safely preserved.',
      );
    }
  };

  return (
    <View style={{ gap: 12 }}>
      {conflicts.length > 0 ? (
        <>
          <SectionTitle title={`Attendance Conflicts — ${conflicts.length} Needs Review`} />
          {!isOnline ? (
            <Card style={{ borderColor: p.warning, backgroundColor: p.warningSoft, gap: 6 }}>
              <Text style={[styles.warnTitle, { color: p.warning }]}>
                Offline — Conflict Resolution Paused Safely
              </Text>
              <Text style={[styles.metaLine, { color: p.textSecondary }]}>
                Reconnect to the internet before resolving so AttendanceOS can back up both
                versions, sync to the cloud, and verify convergence.
              </Text>
            </Card>
          ) : null}

          {conflicts.map((conflict) => {
            const meta = getMetadata(conflict);
            const busy = submittingKey === conflict.recordKey;
            const localRev =
              conflict.localRecord.revision ?? (conflict.localRecord.editCount ?? 0) + 1;
            const remoteRev =
              conflict.remoteRecord.revision ?? (conflict.remoteRecord.editCount ?? 0) + 1;

            return (
              <Card key={conflict.recordKey} style={{ gap: 12, borderColor: p.danger }}>
                <View style={styles.headerRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.title, { color: p.text }]}>
                      {meta.subjectCode ? `${meta.subjectCode} · ` : ''}
                      {meta.subjectName}
                    </Text>
                    <Text style={[styles.metaLine, { color: p.textSecondary }]}>
                      {conflict.date} · {meta.classTime}
                    </Text>
                    <Text style={[styles.metaLine, { color: p.textMuted }]}>
                      {meta.semesterName} · {meta.sessionTypeLabel}
                    </Text>
                  </View>
                  <Badge label="Needs Review" tone="danger" />
                </View>

                <View style={styles.compareGrid}>
                  <View
                    style={[
                      styles.versionBox,
                      { backgroundColor: p.cardMuted, borderColor: p.border },
                    ]}>
                    <View style={styles.versionTop}>
                      <Text style={[styles.versionTitle, { color: p.text }]}>Local Version</Text>
                      <Badge
                        label={formatStatusLabel(conflict.localRecord)}
                        tone={statusTone(conflict.localRecord)}
                      />
                    </View>
                    <Text style={[styles.versionMeta, { color: p.textSecondary }]}>
                      Revision: Rev {localRev} ({conflict.localRecord.editCount ?? 0} edits)
                    </Text>
                    <Text style={[styles.versionMeta, { color: p.textSecondary }]}>
                      Updated: {formatTimestamp(conflict.localRecord.updatedAt)}
                    </Text>
                    <Text style={[styles.versionMeta, { color: p.textMuted }]}>
                      Source: {formatDeviceSource(conflict.localRecord.deviceId, localDeviceId)}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.versionBox,
                      { backgroundColor: p.cardMuted, borderColor: p.border },
                    ]}>
                    <View style={styles.versionTop}>
                      <Text style={[styles.versionTitle, { color: p.text }]}>Cloud Version</Text>
                      <Badge
                        label={formatStatusLabel(conflict.remoteRecord)}
                        tone={statusTone(conflict.remoteRecord)}
                      />
                    </View>
                    <Text style={[styles.versionMeta, { color: p.textSecondary }]}>
                      Revision: Rev {remoteRev} ({conflict.remoteRecord.editCount ?? 0} edits)
                    </Text>
                    <Text style={[styles.versionMeta, { color: p.textSecondary }]}>
                      Updated: {formatTimestamp(conflict.remoteRecord.updatedAt)}
                    </Text>
                    <Text style={[styles.versionMeta, { color: p.textMuted }]}>
                      Source: {formatDeviceSource(conflict.remoteRecord.deviceId, localDeviceId)}
                    </Text>
                  </View>
                </View>

                <View style={styles.actionCol}>
                  <View style={styles.actionRow}>
                    <View style={{ flex: 1 }}>
                      <ActionButton
                        title="Keep Local Version"
                        variant="secondary"
                        disabled={busy || isResolvingGlobally}
                        onPress={() => openConfirmModal(conflict, 'local')}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <ActionButton
                        title="Keep Cloud Version"
                        variant="outline"
                        disabled={busy || isResolvingGlobally}
                        onPress={() => openConfirmModal(conflict, 'remote')}
                      />
                    </View>
                  </View>
                  <ActionButton
                    title="Review and Resolve"
                    icon="shield-checkmark-outline"
                    disabled={busy || isResolvingGlobally}
                    onPress={() => openConfirmModal(conflict, 'local')}
                  />
                </View>
              </Card>
            );
          })}
        </>
      ) : null}

      {conflictBackups.length > 0 ? (
        <Card style={{ gap: 6 }}>
          <View style={styles.headerRow}>
            <Text style={[styles.versionTitle, { color: p.text }]}>
              Conflict Resolution Backups
            </Text>
            <Badge label={`${conflictBackups.length} Saved`} tone="success" />
          </View>
          <Text style={[styles.metaLine, { color: p.textMuted }]}>
            Both Local and Cloud versions of resolved conflicts remain archived locally on this
            device for audit safety.
          </Text>
        </Card>
      ) : null}

      <Modal
        visible={reviewState !== null}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!submittingKey) setReviewState(null);
        }}>
        <View style={styles.modalBackdrop}>
          <View
            style={[styles.modalSheet, { backgroundColor: p.card, borderColor: p.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: p.text }]}>Review &amp; Confirm</Text>
              <Pressable
                disabled={submittingKey !== null}
                onPress={() => setReviewState(null)}>
                <Ionicons name="close" size={22} color={p.textMuted} />
              </Pressable>
            </View>

            {reviewState ? (
              <ScrollView contentContainerStyle={{ gap: 12 }}>
                {(() => {
                  const { conflict, selectedChoice } = reviewState;
                  const meta = getMetadata(conflict);
                  const chosen =
                    selectedChoice === 'local' ? conflict.localRecord : conflict.remoteRecord;
                  const other =
                    selectedChoice === 'local' ? conflict.remoteRecord : conflict.localRecord;

                  return (
                    <>
                      <Text style={[styles.title, { color: p.text }]}>
                        {meta.subjectCode ? `${meta.subjectCode} · ` : ''}
                        {meta.subjectName}
                      </Text>
                      <Text style={[styles.metaLine, { color: p.textSecondary }]}>
                        {conflict.date} · {meta.classTime} · {meta.sessionTypeLabel} ·{' '}
                        {meta.semesterName}
                      </Text>

                      <View style={styles.actionRow}>
                        <Pressable
                          onPress={() =>
                            setReviewState({ conflict, selectedChoice: 'local' })
                          }
                          style={[
                            styles.choicePill,
                            {
                              borderColor:
                                selectedChoice === 'local' ? p.primary : p.border,
                              backgroundColor:
                                selectedChoice === 'local' ? p.primarySoft : p.cardMuted,
                            },
                          ]}>
                          <Text
                            style={[
                              styles.choiceTitle,
                              { color: selectedChoice === 'local' ? p.primary : p.text },
                            ]}>
                            Keep Local
                          </Text>
                          <Text style={[styles.metaLine, { color: p.textSecondary }]}>
                            {formatStatusLabel(conflict.localRecord)}
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() =>
                            setReviewState({ conflict, selectedChoice: 'remote' })
                          }
                          style={[
                            styles.choicePill,
                            {
                              borderColor:
                                selectedChoice === 'remote' ? p.primary : p.border,
                              backgroundColor:
                                selectedChoice === 'remote' ? p.primarySoft : p.cardMuted,
                            },
                          ]}>
                          <Text
                            style={[
                              styles.choiceTitle,
                              { color: selectedChoice === 'remote' ? p.primary : p.text },
                            ]}>
                            Keep Cloud
                          </Text>
                          <Text style={[styles.metaLine, { color: p.textSecondary }]}>
                            {formatStatusLabel(conflict.remoteRecord)}
                          </Text>
                        </Pressable>
                      </View>

                      <View
                        style={[
                          styles.consequenceBox,
                          { backgroundColor: p.cardMuted, borderColor: p.border },
                        ]}>
                        <Text style={[styles.versionTitle, { color: p.text }]}>
                          What will happen when you confirm
                        </Text>
                        <Text style={[styles.metaLine, { color: p.textSecondary }]}>
                          • Active attendance for this class becomes{' '}
                          <Text style={{ fontWeight: '800', color: p.text }}>
                            {formatStatusLabel(chosen)}
                          </Text>
                          .
                        </Text>
                        <Text style={[styles.metaLine, { color: p.textSecondary }]}>
                          • The other version ({formatStatusLabel(other)}) will NOT be lost — both
                          Local and Cloud copies are backed up locally first.
                        </Text>
                        <Text style={[styles.metaLine, { color: p.textSecondary }]}>
                          • The selected version syncs directly to the cloud and is verified
                          before clearing this warning. If offline or sync fails, the conflict stays
                          open.
                        </Text>
                        <Text style={[styles.metaLine, { color: p.textMuted }]}>
                          Note: This slot represents one scheduled class session ({conflict.date}),
                          so keeping both as separate attendance entries is disabled to prevent
                          duplicate calculation inflation.
                        </Text>
                      </View>

                      {resolveError ? (
                        <View
                          style={[
                            styles.consequenceBox,
                            { backgroundColor: p.dangerSoft, borderColor: p.danger },
                          ]}>
                          <Text style={{ color: p.danger, fontSize: 12, fontWeight: '700' }}>
                            {resolveError}
                          </Text>
                        </View>
                      ) : null}

                      {submittingKey ? (
                        <View style={styles.syncingRow}>
                          <ActivityIndicator size="small" color={p.primary} />
                          <Text style={[styles.metaLine, { color: p.primary }]}>
                            Syncing and verifying with cloud…
                          </Text>
                        </View>
                      ) : null}

                      <ActionButton
                        title={
                          submittingKey
                            ? 'Verifying with Cloud...'
                            : `Confirm: Keep ${selectedChoice === 'local' ? 'Local' : 'Cloud'} Version`
                        }
                        icon="checkmark-circle-outline"
                        disabled={submittingKey !== null || !isOnline}
                        onPress={() => void handleConfirmResolve()}
                      />
                    </>
                  );
                })()}
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: { fontSize: 15, fontWeight: '800' },
  warnTitle: { fontSize: 13, fontWeight: '800' },
  metaLine: { fontSize: 12, lineHeight: 17 },
  compareGrid: { gap: 10 },
  versionBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  versionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 2,
  },
  versionTitle: { fontSize: 13, fontWeight: '700' },
  versionMeta: { fontSize: 12, lineHeight: 17 },
  actionCol: { gap: 8 },
  actionRow: { flexDirection: 'row', gap: 8 },
  choicePill: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  choiceTitle: { fontSize: 13, fontWeight: '800' },
  consequenceBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  syncingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 20,
    paddingBottom: 32,
    gap: 12,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
});
