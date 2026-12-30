import Constants from 'expo-constants';

import type { ReleaseNoteEntry } from '@/services/releaseNotes';

export const GITHUB_REPO_OWNER = 'Vishvam565';
export const GITHUB_REPO_NAME = 'MyAndroidApp';
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;

export interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

export interface GitHubReleaseApiResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export interface GitHubReleaseCheckResult {
  hasUpdate: boolean;
  version: string | null;
  releaseNote: ReleaseNoteEntry | null;
  downloadUrl: string | null;
  releaseUrl: string | null;
  errorMessage?: string | null;
}

export function normalizeVersionTag(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

export function parseSemverTuple(raw: string): [number, number, number] | null {
  const clean = normalizeVersionTag(raw).split(/[-+]/)[0]?.trim() ?? '';
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(clean);
  if (!match) return null;
  return [
    Number(match[1] ?? 0),
    Number(match[2] ?? 0),
    Number(match[3] ?? 0),
  ];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemverTuple(a);
  const pb = parseSemverTuple(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i]! > pb[i]!) return 1;
    if (pa[i]! < pb[i]!) return -1;
  }
  return 0;
}

export function isTrustedGitHubReleaseUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  return (
    trimmed.startsWith(`https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/`) ||
    trimmed.startsWith('https://objects.githubusercontent.com/') ||
    trimmed.startsWith('https://release-assets.githubusercontent.com/')
  );
}

export function parseGitHubReleaseNotes(body: string | undefined | null): string[] {
  if (!body || typeof body !== 'string') {
    return ['A new AttendanceOS release is available on GitHub Releases.'];
  }
  const lines = body
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\s]+/, '').trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .slice(0, 6);
  return lines.length > 0
    ? lines
    : ['A new AttendanceOS release is available on GitHub Releases.'];
}

export function evaluateGitHubReleasePayload(
  payload: GitHubReleaseApiResponse,
  currentVersion: string,
): GitHubReleaseCheckResult {
  if (payload.draft || payload.prerelease) {
    return {
      hasUpdate: false,
      version: null,
      releaseNote: null,
      downloadUrl: null,
      releaseUrl: null,
    };
  }

  const tag = typeof payload.tag_name === 'string' ? payload.tag_name.trim() : '';
  if (!tag || compareSemver(tag, currentVersion) <= 0) {
    return {
      hasUpdate: false,
      version: tag ? normalizeVersionTag(tag) : null,
      releaseNote: null,
      downloadUrl: null,
      releaseUrl: null,
    };
  }

  const apkAsset = Array.isArray(payload.assets)
    ? payload.assets.find(
        (asset) =>
          typeof asset?.name === 'string' &&
          asset.name.toLowerCase().endsWith('.apk') &&
          isTrustedGitHubReleaseUrl(asset.browser_download_url),
      )
    : undefined;

  const releaseUrl = isTrustedGitHubReleaseUrl(payload.html_url)
    ? payload.html_url!.trim()
    : GITHUB_RELEASES_PAGE_URL;
  const downloadUrl =
    apkAsset?.browser_download_url && isTrustedGitHubReleaseUrl(apkAsset.browser_download_url)
      ? apkAsset.browser_download_url.trim()
      : releaseUrl;

  const cleanVersion = normalizeVersionTag(tag);
  const releaseDate =
    typeof payload.published_at === 'string' && payload.published_at.length >= 10
      ? payload.published_at.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  return {
    hasUpdate: true,
    version: cleanVersion,
    downloadUrl,
    releaseUrl,
    releaseNote: {
      releaseId: `gh-${cleanVersion}`,
      releaseLabel: `v${cleanVersion} (GitHub Release)`,
      releaseTitle:
        typeof payload.name === 'string' && payload.name.trim()
          ? payload.name.trim()
          : `AttendanceOS v${cleanVersion}`,
      releaseDate,
      notes: parseGitHubReleaseNotes(payload.body),
      targetChannel: 'production',
      runtimeCompatibility: 'android-apk',
    },
  };
}

export async function checkGitHubLatestRelease(
  currentVersion: string = Constants.expoConfig?.version ?? '1.0.0',
): Promise<GitHubReleaseCheckResult> {
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller
    ? setTimeout(() => controller.abort(), 8000)
    : null;

  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_API, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'AttendanceOS-App',
        'Cache-Control': 'no-cache',
      },
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (res.status === 404) {
      console.info('[UpdateCheck] GitHub latest release returned 404');
      return {
        hasUpdate: false,
        version: null,
        releaseNote: null,
        downloadUrl: null,
        releaseUrl: null,
      };
    }

    if (!res.ok) {
      console.warn('[UpdateCheck] GitHub API HTTP error:', res.status);
      return {
        hasUpdate: false,
        version: null,
        releaseNote: null,
        downloadUrl: null,
        releaseUrl: null,
        errorMessage: `GitHub Release check returned HTTP ${res.status}.`,
      };
    }

    const payload = (await res.json()) as GitHubReleaseApiResponse;
    const evaluated = evaluateGitHubReleasePayload(payload, currentVersion);
    console.info('[UpdateCheck] GitHub release evaluated:', {
      currentVersion,
      latestTag: payload.tag_name ?? null,
      hasUpdate: evaluated.hasUpdate,
    });
    return evaluated;
  } catch (err) {
    return {
      hasUpdate: false,
      version: null,
      releaseNote: null,
      downloadUrl: null,
      releaseUrl: null,
      errorMessage:
        err instanceof Error ? err.message : 'Unable to reach GitHub Releases.',
    };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
