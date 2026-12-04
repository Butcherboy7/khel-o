/**
 * A web page cannot force the LinkedIn app to open, but it can ask nicely:
 * - Android Chrome: an intent:// link that targets the LinkedIn app, falling back to the normal page.
 * - iPhone: opening the link in the same tab (not a new one) lets iOS hand it to the app.
 * - Anything else (computers): the normal link in a new tab.
 */
export function openLinkedIn(url: string, e: { preventDefault: () => void }): void {
  try {
    const u = new URL(url);
    if (!/(^|\.)(linkedin\.com|lnkd\.in)$/.test(u.hostname)) return;
    const ua = navigator.userAgent;
    if (/Android/i.test(ua)) {
      e.preventDefault();
      const path = `${u.hostname}${u.pathname}${u.search}`;
      window.location.href = `intent://${path}#Intent;scheme=https;package=com.linkedin.android;S.browser_fallback_url=${encodeURIComponent(u.toString())};end`;
    } else if (/iPhone|iPad|iPod/i.test(ua)) {
      e.preventDefault();
      window.location.href = u.toString();
    }
  } catch { /* a bad link just opens normally */ }
}
