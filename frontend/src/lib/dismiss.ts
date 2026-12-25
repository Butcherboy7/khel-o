/**
 * What "back" means while something is open on top of the page.
 *
 * People close things by habit: the Android back gesture, the iPhone edge swipe, the browser's back button. Without
 * this they all left the page and lost the person's place. With it, back closes the top-most sheet first.
 *
 *  - Android: CloseWatcher, the browser's own "back closes this" (no extra history entry).
 *  - Everywhere else: one marked history entry with the same address, so back lands on the same page and closes the
 *    sheet. If the sheet was already closed another way, that spare entry is stepped over, so back never feels dead.
 */

interface Layer { close: () => void }
interface Watcher { onclose: (() => void) | null; destroy: () => void }

const MARK = '__sheet';
const BASE = '__under';
/** Time a close gets to actually take the sheet away before we assume it stayed open. */
const SETTLE_MS = 80;

const layers: Layer[] = [];
/** The marked entry we are standing on (or were, when the page address was changed underneath it). */
let marker: string | null = null;
let watching = false;
let n = 0;

const state = (): Record<string, unknown> => (window.history.state ?? {}) as Record<string, unknown>;

function watcherClass(): (new () => Watcher) | null {
  if (!/Android/i.test(navigator.userAgent)) return null;
  return (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher ?? null;
}

function mark(tries = 0): void {
  // Before the router has written its first note, a marked entry would make back reload the page. Wait for it.
  if (!state().__NA && tries < 20) {
    window.setTimeout(() => { if (layers.length) mark(tries + 1); }, 50);
    return;
  }
  if (marker && state()[MARK] === marker) return; // a spare entry from the last sheet: use it again
  const id = `${Date.now().toString(36)}${n++}`;
  // Next.js keeps its own notes in history.state; copying them keeps its router working on both entries.
  window.history.replaceState({ ...state(), [BASE]: id }, '');
  window.history.pushState({ ...state(), [BASE]: undefined, [MARK]: id }, '');
  marker = id;
}

function onPop(): void {
  const s = state();
  const from = marker;
  marker = typeof s[MARK] === 'string' ? (s[MARK] as string) : null;
  if (!from || s[BASE] !== from) return;
  const top = layers[layers.length - 1];
  if (!top) {
    window.history.back(); // nothing to close: carry on to where back was meant to go
    return;
  }
  top.close();
  window.setTimeout(() => { if (layers.length) mark(); }, SETTLE_MS);
}

/** Listens from the first page on, so a spare entry left before a reload is still stepped over. */
export function watchBack(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  const m = state()[MARK];
  marker = typeof m === 'string' ? m : null;
  window.addEventListener('popstate', onPop);
}

/** Register something that is open. Returns the function to call once it is closed. */
export function openLayer(close: () => void): () => void {
  watchBack();
  const layer: Layer = { close };
  layers.push(layer);
  const Watch = watcherClass();
  let w: Watcher | null = null;
  let gone = false;
  const arm = () => {
    if (!Watch || gone) return;
    w = new Watch();
    w.onclose = () => {
      close();
      window.setTimeout(arm, SETTLE_MS);
    };
  };
  if (Watch) arm();
  else mark();
  return () => {
    gone = true;
    w?.destroy();
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
  };
}
