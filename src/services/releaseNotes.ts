export interface ReleaseNoteEntry {
  releaseId: string;
  releaseLabel: string;
  releaseTitle: string;
  releaseDate: string;
  notes: readonly string[];
  targetChannel: 'production' | 'preview';
  runtimeCompatibility: string;
}

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  releaseId: '2026-12-26-ota-push-sync',
  releaseLabel: 'v1.0.0 (OTA Release)',
  releaseTitle: 'AttendanceOS Improvements',
  releaseDate: '2026-12-26',
  notes: [
    'Improved automatic in-app update detection and safe restart.',
    'Added Android push notifications for new AttendanceOS releases.',
    'Improved Firebase Cloud Sync session refresh and reliability.',
    'Improved attendance schedule diagnostics and PDF report accuracy.',
  ],
  targetChannel: 'production',
  runtimeCompatibility: 'fingerprint',
};

export function formatReleaseNotesBody(
  entry: ReleaseNoteEntry = LATEST_RELEASE_NOTE,
): string {
  return entry.notes.map((line) => `• ${line}`).join('\n');
}
