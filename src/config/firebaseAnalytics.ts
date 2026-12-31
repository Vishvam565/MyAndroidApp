/**
 * Native Android/iOS stub for Firebase Web Analytics.
 * firebase/analytics relies on browser DOM/cookie APIs and is only loaded on web.
 */
export async function initWebAnalyticsSafely(): Promise<void> {
  // No-op on native platforms.
}
