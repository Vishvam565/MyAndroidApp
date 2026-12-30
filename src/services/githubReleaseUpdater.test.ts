import { describe, expect, it, vi } from 'vitest';

import {
  compareSemver,
  evaluateGitHubReleasePayload,
  isTrustedGitHubReleaseUrl,
  parseGitHubReleaseNotes,
} from '@/services/githubReleaseUpdater';

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.0' } },
}));

describe('githubReleaseUpdater', () => {
  it('compares semantic versions accurately', () => {
    expect(compareSemver('v1.0.1', '1.0.0')).toBe(1);
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('0.9.9', '1.0.0')).toBe(-1);
  });

  it('ignores draft and prerelease GitHub releases', () => {
    expect(
      evaluateGitHubReleasePayload(
        { tag_name: 'v1.2.0', draft: true },
        '1.0.0',
      ).hasUpdate,
    ).toBe(false);
    expect(
      evaluateGitHubReleasePayload(
        { tag_name: 'v1.2.0-rc.1', prerelease: true },
        '1.0.0',
      ).hasUpdate,
    ).toBe(false);
  });

  it('selects verified .apk asset and parses release notes for newer releases', () => {
    const res = evaluateGitHubReleasePayload(
      {
        tag_name: 'v1.1.0',
        name: 'AttendanceOS v1.1.0',
        published_at: '2026-12-30T15:00:00Z',
        html_url: 'https://github.com/Vishvam565/MyAndroidApp/releases/tag/v1.1.0',
        body: '- Fixed Cloud Sync\n- Added automatic update popup',
        assets: [
          {
            name: 'AttendanceOS-v1.1.0.apk',
            browser_download_url:
              'https://github.com/Vishvam565/MyAndroidApp/releases/download/v1.1.0/AttendanceOS-v1.1.0.apk',
          },
        ],
      },
      '1.0.0',
    );

    expect(res.hasUpdate).toBe(true);
    expect(res.version).toBe('1.1.0');
    expect(res.downloadUrl).toContain('AttendanceOS-v1.1.0.apk');
    expect(res.releaseNote?.notes).toEqual([
      'Fixed Cloud Sync',
      'Added automatic update popup',
    ]);
  });

  it('rejects untrusted non-GitHub download URLs', () => {
    expect(
      isTrustedGitHubReleaseUrl(
        'https://github.com/Vishvam565/MyAndroidApp/releases/download/v1.0.1/app.apk',
      ),
    ).toBe(true);
    expect(isTrustedGitHubReleaseUrl('http://evil.example.com/app.apk')).toBe(false);
    expect(isTrustedGitHubReleaseUrl('https://evil.example.com/app.apk')).toBe(false);
    expect(parseGitHubReleaseNotes('')).toHaveLength(1);
  });
});
