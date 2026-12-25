/** How far this visit has scrolled, in pixels. Counted for the joke at the end of the page, never sent anywhere. */
let total = 0;
let last = 0;
let on = false;

export function countScrolling(): void {
  if (on || typeof window === 'undefined') return;
  on = true;
  const add = () => {
    const y = Math.max(0, window.scrollY);
    const step = Math.abs(y - last);
    last = y;
    // A jump bigger than a few screens is a page change or "back to top", not a thumb.
    if (step < window.innerHeight * 3) total += step;
  };
  add();
  window.addEventListener('scroll', add, { passive: true });
}

export const scrolledPixels = (): number => total;
