import { useCallback } from 'react';
import { useRouter } from 'next/navigation';

/** Pages opened inside KHEL-O since this tab loaded. */
let moves = 0;
let lastPath: string | null = null;

/** Called by Habits on every page change. */
export function countPage(path: string): void {
  if (lastPath !== null && lastPath !== path) moves += 1;
  lastPath = path;
}

/** Is the page behind this one ours? A shared link or a QR code opens with nothing of ours behind it. */
export function cameFromHere(): boolean {
  if (typeof window === 'undefined' || window.history.length <= 1) return false;
  return moves > 0 || document.referrer.startsWith(`${window.location.origin}/`);
}

/** Back to where they were on KHEL-O, or to `home` when they came straight here from outside. */
export function useGoBack(home = '/'): () => void {
  const router = useRouter();
  return useCallback(() => (cameFromHere() ? router.back() : router.push(home)), [router, home]);
}
