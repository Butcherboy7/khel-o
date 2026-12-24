/** The Home challenge banner closes into the Challenges tab once per visit; the tab then carries a tag. */
export const DOCK_EVENT = 'khelo:banner-docked';
/** How long the banner stays open once someone can actually see it. */
export const BANNER_OPEN_MS = 3000;
const key = (slug: string) => `khelo_banner_docked_${slug}`;

export function isBannerDocked(slug: string): boolean {
  try { return sessionStorage.getItem(key(slug)) === '1'; } catch { return false; }
}

export function markBannerDocked(slug: string): void {
  try { sessionStorage.setItem(key(slug), '1'); } catch { /* private mode: it closes again next time */ }
  window.dispatchEvent(new Event(DOCK_EVENT));
}
