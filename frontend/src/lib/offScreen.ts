let watcher: IntersectionObserver | null = null;

/**
 * Ref for anything with looping decoration inside it: the loops stop while it is out of sight (globals.css, [data-off]).
 * On a slow phone, loops nobody could see were half of the work of scrolling Home.
 */
export function restOffScreen(el: HTMLElement | null): (() => void) | undefined {
  if (!el || typeof IntersectionObserver === 'undefined') return undefined;
  watcher ??= new IntersectionObserver(
    (seen) => seen.forEach((e) => (e.target as HTMLElement).toggleAttribute('data-off', !e.isIntersecting)),
    { rootMargin: '80px' },
  );
  const w = watcher;
  w.observe(el);
  return () => w.unobserve(el);
}
