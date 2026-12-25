'use client';

import React, { useRef, useState, useCallback, useMemo, useEffect } from 'react';
import { AlertTriangle, Sparkles, Plus, Minus, Move, Flame } from 'lucide-react';
import {
  timeToMinutes,
  minutesToTimeAndDayOffset,
  formatMinutesTo12h,
  getTodayString,
  calculateWindowRemainingSeats,
} from '@/lib/format';

interface BookedSlot {
  startTime: string;
  endTime: string;
  seatsCount?: number;
  /** Café view only: paid online, sold at the café, or kept off sale. */
  kind?: 'online' | 'walkin' | 'blocked';
}

/** A price window drawn as a thin coloured strip over the hours it covers. */
export interface PriceBand {
  start: string;
  end: string;
  perHour: number;
  minHours?: number;
}

type SegState = 'AVAILABLE' | 'BOOKED' | 'PAST' | 'LATER';
type SegKind = 'online' | 'walkin' | 'blocked';

/** Distinct, colour-blind-safe-ish hues for price windows (paired with labels in the key). */
export const BAND_COLOURS = ['#0ea5e9', '#f59e0b', '#8b5cf6', '#14b8a6', '#ec4899', '#84cc16'];

const STRIPE = (c: string) => ({
  backgroundColor: c,
  backgroundImage: 'repeating-linear-gradient(135deg, rgba(255,255,255,0.9) 0, rgba(255,255,255,0.9) 1.5px, transparent 0, transparent 4px)',
});
const KIND_STYLE: Record<SegKind, React.CSSProperties> = {
  online: STRIPE('#ef4444'),
  walkin: STRIPE('#8b5cf6'),
  blocked: {
    backgroundColor: '#6b7280',
    backgroundImage: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.55) 0, rgba(255,255,255,0.55) 1.5px, transparent 0, transparent 4px)',
  },
};
const KIND_LABEL: Record<SegKind, string> = { online: 'Booked online', walkin: 'Walk-in', blocked: 'Blocked' };

interface AvailabilityBadge {
  remainingSeats?: number;
  /** Skip the one-time slider coachmark (e.g. the user has booked before). */
  skipCoachmark?: boolean;
}

// Default floor. The API floor is 15 min; each setup's own minimum
// (min_booking_minutes) arrives as the minDurationMinutes prop and is
// re-checked in booking_service. Anything the
// picker lets a customer build outside this range is quoted a price and then
// rejected with a 422 at submit, so both bounds must match on both sides.
const MIN_DURATION_HOURS = 1;
const MIN_DURATION_MIN = MIN_DURATION_HOURS * 60;
// The ceiling; each caller passes its own longest (8 hr unless a setup sells a full-day pass).
const MAX_DURATION_HOURS = 12;
const MAX_DURATION_MIN = MAX_DURATION_HOURS * 60;

// Only 15, 30, then 30-minute steps up to 8h are bookable lengths — 45 min,
// 1h15, etc. are never valid, even on a 15-min-minimum setup. Mirrors
// app/core/duration.py's allowed_minutes exactly; booking_service rejects
// anything else with a 422, so the picker must never be able to land on one.
function allowedDurationsMin(minDurMin: number, maxDurMin: number = MAX_DURATION_MIN, only?: number[]): number[] {
  const lengths = [15, 30].filter((m) => m >= minDurMin);
  for (let m = 60; m <= MAX_DURATION_MIN; m += 30) lengths.push(m);
  return lengths.filter((m) => m <= maxDurMin && (!only?.length || only.includes(m)));
}

/** Nearest allowed length to a raw (drag-computed) minute count. */
function snapDurationMin(raw: number, minDurMin: number, maxMin: number = MAX_DURATION_MIN, only?: number[]): number {
  const all = allowedDurationsMin(minDurMin, MAX_DURATION_MIN, only);
  const fit = all.filter((a) => a <= maxMin);
  const allowed = fit.length ? fit : [all[0]];
  let best = allowed[0];
  for (const a of allowed) {
    if (Math.abs(a - raw) < Math.abs(best - raw)) best = a;
  }
  return best;
}

interface TimelineRangePickerProps {
  openingTime?: string;
  closingTime?: string;
  selectedDate: string;
  startTime: string;
  durationHours: number;
  // dayOffset: how many calendar days past `selectedDate` the emitted
  // startTime actually falls on (0 = same day, 1 = the overnight tail past
  // midnight). Callers must add this to selectedDate to get the effective
  // session date — see minutesToTimeAndDayOffset in lib/format.ts.
  // `auto` = the picker corrected the slot itself (e.g. to fit before closing),
  // not a choice the customer made.
  onChange: (newStartTime: string, newDurationHours: number, dayOffset: number, auto?: boolean) => void;
  bookedSlots?: BookedSlot[];
  totalSeats?: number;
  requestedSeats?: number;
  remainingSeats?: number;
  /** What one bookable unit is called in the availability badge ('seat', or 'cabin'). */
  unitName?: string;
  /** Skip the one-time slider coachmark (e.g. the user has booked before). */
  skipCoachmark?: boolean;
  /** Shortest session this setup allows (owner-set; VR is often 15). */
  minDurationMinutes?: number;
  /** Snap step for start/length: 15 for short-session setups, else 30. */
  stepMinutes?: number;
  /** Longest session this setup allows (owner-set; default 8 hours). */
  maxDurationMinutes?: number | null;
  /** Only these lengths can be picked (a café selling 1, 3 and 5 hour packages). */
  onlyDurationsMinutes?: number[];
  /** A slot the café has confirmed free (a founder-shared link). Everything else free-looking is drawn "ask first". */
  confirmedSlot?: { date: string; start: string; hours: number } | null;
  /** Rendered inside the same card under the slider (checkout puts Players here). */
  children?: React.ReactNode;
  /** Café view: colour booked hours by what they are (online, walk-in, blocked). */
  ownerView?: boolean;
  /** Price windows to draw over the hours (and list in the key). */
  priceBands?: PriceBand[];
  /** Minutes (on this slider's axis) from which online booking is not open yet. */
  bookableUntilMin?: number | null;
}

/** "9:30 – 11:30 PM", or "11:30 PM – 1:30 AM" when the session crosses noon or midnight. */
function formatRange(start: number, end: number): string {
  const a = formatMinutesTo12h(start);
  const b = formatMinutesTo12h(end);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}

/** 90 -> "1 hr 30", 120 -> "2 hr", 30 -> "30 min": the same wording as the rest of checkout. */
function formatLength(raw: number): string {
  // Whole minutes only: moving the bar adds and subtracts float minutes, and a
  // leftover like 1e-13 used to print as "5 hr 1.1368683772161603e-13".
  const minutes = Math.round(raw);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} hr ${m}` : `${h} hr`;
}

function formatPlayoTime(minutes: number): string {
  const totalHours = Math.floor(minutes / 60);
  const h24 = totalHours % 24;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12} ${ampm}`;
}

export function TimelineRangePicker({
  openingTime = '09:00:00',
  closingTime = '23:00:00',
  selectedDate,
  startTime,
  durationHours,
  onChange,
  bookedSlots = [],
  totalSeats = 10,
  requestedSeats = 1,
  remainingSeats,
  unitName = 'seat',
  skipCoachmark = false,
  minDurationMinutes = MIN_DURATION_MIN,
  stepMinutes = 30,
  maxDurationMinutes,
  onlyDurationsMinutes,
  confirmedSlot = null,
  children,
  ownerView = false,
  priceBands,
  bookableUntilMin = null,
}: TimelineRangePickerProps) {
  const G = stepMinutes;
  const minDurMin = Math.max(G, minDurationMinutes);
  const maxDurMin = Math.max(minDurMin, Math.min(MAX_DURATION_MIN, maxDurationMinutes ?? MAX_DURATION_MIN));
  const minDurHours = minDurMin / 60;
  const outerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const [containerWidth, setContainerWidth] = useState(360);
  const isUserScrolling = useRef(false);
  const scrollEndTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The programmatic smooth-scroll from centerSelectionInViewport fires the
  // same native 'scroll' event as user interaction, at intermediate
  // positions partway through its animation. Without this guard, that
  // motion gets misread as the user dragging the timeline and spuriously
  // calls onChange with whatever the mid-animation position decodes to
  // (typically the venue's opening time), silently overwriting the actual
  // selected slot on every mount.
  const isProgrammaticScroll = useRef(false);
  const programmaticScrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Drag interaction states
  const [dragMode, setDragMode] = useState<'start' | 'end' | 'pan' | null>(null);
  const dragStartX = useRef(0);
  const dragStartY = useRef(0);
  // Direction lock for a drag: nothing moves until the finger has clearly
  // gone sideways ('h'); a mostly-vertical start ('v') abandons the drag so
  // the page scrolls instead (the handles use touch-action: pan-y, so the
  // browser takes vertical pans natively and cancels our pointer).
  const dragAxis = useRef<'h' | 'v' | null>(null);
  const dragStartMin = useRef(0);
  const dragDurMin = useRef(0);
  // Horizontal scroll position at the start of the drag and the finger's latest
  // x: the drag is measured in TRACK coordinates, so the track can scroll along
  // under a held finger (edge auto-scroll) and the handle keeps extending.
  const dragStartScroll = useRef(0);
  const lastClientX = useRef(0);
  const activeDrag = useRef<'start' | 'end' | 'pan' | null>(null);
  const edgeRaf = useRef<number | null>(null);
  const applyDragRef = useRef<(x: number) => void>(() => {});
  // The handle follows the finger continuously: while dragging, this holds the
  // raw (un-snapped) minutes. Nothing is committed to the parent until release,
  // when the nearest allowed length is picked.
  const [live, setLive] = useState<{ start: number; end: number } | null>(null);
  const liveRef = useRef<{ start: number; end: number } | null>(null);
  // Brief ease on the release snap only (never while the finger is down).
  const [settling, setSettling] = useState(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // First-time coachmark: shown once per browser so a new customer knows the
  // triangles drag and the track swipes, then dismisses itself. Any real
  // interaction with the timeline (drag or scroll) also dismisses it early.
  const HINT_KEY = 'khelo_timeline_hint_seen';
  const [showHint, setShowHint] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || skipCoachmark) return;
    let seen = false;
    try {
      seen = Boolean(window.localStorage.getItem(HINT_KEY));
    } catch {
      seen = true; // storage blocked: don't nag on every visit
    }
    if (!seen) {
      setShowHint(true);
      const timer = setTimeout(() => {
        setShowHint(false);
        try {
          window.localStorage.setItem(HINT_KEY, '1');
        } catch {}
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [skipCoachmark]);
  const dismissHint = useCallback(() => {
    if (typeof window === 'undefined') return;
    setShowHint(false);
    try {
      window.localStorage.setItem(HINT_KEY, '1');
    } catch {}
  }, []);

  useEffect(() => () => {
    if (edgeRaf.current != null) cancelAnimationFrame(edgeRaf.current);
    if (settleTimer.current) clearTimeout(settleTimer.current);
  }, []);

  // Measure container width
  useEffect(() => {
    if (!outerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(entry.contentRect.width);
        }
      }
    });
    observer.observe(outerRef.current);
    return () => observer.disconnect();
  }, []);

  // ── Minute boundaries ─────────────────────────────────────────────────────
  const openMin = useMemo(() => timeToMinutes(openingTime), [openingTime]);
  const closeMin = useMemo(() => {
    let c = timeToMinutes(closingTime);
    if (c <= timeToMinutes(openingTime)) c += 1440;
    return c;
  }, [openingTime, closingTime]);

  const minValidStart = useMemo(() => {
    if (selectedDate === getTodayString()) {
      const now = new Date();
      const cur = now.getHours() * 60 + now.getMinutes();
      return Math.max(openMin, Math.ceil((cur + 10) / G) * G);
    }
    return openMin;
  }, [selectedDate, openMin]);

  // Current selection
  const selStart = useMemo(() => {
    let s = timeToMinutes(startTime);
    if (s < openMin) s += 1440;
    return Math.max(minValidStart, Math.min(closeMin - minDurMin, s));
  }, [startTime, openMin, closeMin, minValidStart, minDurMin]);

  const durMin = Math.min(maxDurMin, Math.max(minDurMin, Math.round(durationHours * 60)));
  const selEnd = Math.min(closeMin, selStart + durMin);

  // A session must fit before closing. Late in the day the chosen length can
  // run past it (10:30 PM + 2 hr at an 11:30 PM close): the slider used to cut
  // the time short while the page kept the 2 hr length and price, so the
  // screen said one thing and the charge another. Start earlier when that
  // still works, else shorten the session to what fits.
  useEffect(() => {
    if (dragMode || selStart + durMin <= closeMin) return;
    const earlier = Math.floor((closeMin - durMin) / G) * G;
    if (earlier >= minValidStart) {
      const { time, dayOffset } = minutesToTimeAndDayOffset(earlier);
      onChange(time, durMin / 60, dayOffset, true);
      return;
    }
    const fits = Math.floor((closeMin - selStart) / G) * G;
    if (fits >= minDurMin) {
      const { time, dayOffset } = minutesToTimeAndDayOffset(selStart);
      onChange(time, fits / 60, dayOffset, true);
    }
  }, [selStart, durMin, closeMin, minValidStart, minDurMin, G, dragMode, onChange]);

  // ── Dynamic Slot Width Scale (Compresses dynamically for large durations) ──
  const sidePadding = Math.max(40, containerWidth / 3);
  // A long session zooms the track out so the bar fills at most about half the
  // width. It used to fill the whole width: both handles then sat in the
  // edge-scroll zones at the sides, and a 5 or 6 hr bar was very hard to grab.
  const maxAvailPx = Math.max(100, containerWidth * 0.5);
  // While a handle is held the scale is frozen: otherwise stretching the session
  // past ~3.5h rescales the whole track under the finger and the handle jumps.
  const frozenSlotW = useRef<number | null>(null);
  const liveSlotW = useMemo(() => {
    const numSlots = durMin / G;
    const baseW = 42 * (G / 30); // 84px per hour whatever the step
    if (numSlots * baseW > maxAvailPx) {
      return Math.max(10, maxAvailPx / numSlots);
    }
    return baseW;
  }, [durMin, maxAvailPx, G]);
  const slotW = frozenSlotW.current ?? liveSlotW;

  const spanMin = closeMin - openMin;
  const trackWidthPx = (spanMin / G) * slotW;

  const minToPx = useCallback(
    (m: number) => sidePadding + ((m - openMin) / G) * slotW,
    [openMin, slotW, sidePadding, G]
  );

  const startPx = minToPx(selStart);
  const endPx = minToPx(selEnd);
  const rangePx = endPx - startPx;
  const shownStartPx = live ? minToPx(live.start) : startPx;
  const shownEndPx = live ? minToPx(live.end) : endPx;

  // ── Auto-Centering Scroll Helper ──────────────────────────────────────────
  const centerSelectionInViewport = useCallback(() => {
    if (!scrollRef.current) return;
    const selCenterPx = startPx + rangePx / 2;
    const targetScroll = Math.max(0, selCenterPx - containerWidth / 2);
    isProgrammaticScroll.current = true;
    scrollRef.current.scrollTo({ left: targetScroll, behavior: 'smooth' });
    if (programmaticScrollTimer.current) clearTimeout(programmaticScrollTimer.current);
    programmaticScrollTimer.current = setTimeout(() => {
      isProgrammaticScroll.current = false;
    }, 600);
  }, [startPx, rangePx, containerWidth]);

  // Auto-center on selection/duration changes
  useEffect(() => {
    if (!isUserScrolling.current && !dragMode) {
      centerSelectionInViewport();
    }
  }, [selStart, durMin, centerSelectionInViewport, dragMode]);

  // ── Sync scroll position to startTime when swiping dial ────────────────────
  const handleScroll = useCallback(() => {
    if (!scrollRef.current || dragMode) return;
    if (isProgrammaticScroll.current) return;
    isUserScrolling.current = true;
    dismissHint();

    const centerViewPx = scrollRef.current.scrollLeft + containerWidth / 2;
    const startViewPx = centerViewPx - rangePx / 2;
    const rawMin = openMin + ((startViewPx - sidePadding) / slotW) * G;
    const snappedMin = Math.round(rawMin / G) * G;
    const clampedMin = Math.max(minValidStart, Math.min(closeMin - durMin, snappedMin));

    if (clampedMin !== selStart) {
      const { time, dayOffset } = minutesToTimeAndDayOffset(clampedMin);
      onChange(time, durationHours, dayOffset);
    }

    if (scrollEndTimer.current) clearTimeout(scrollEndTimer.current);
    scrollEndTimer.current = setTimeout(() => {
      isUserScrolling.current = false;
    }, 200);
  }, [containerWidth, rangePx, openMin, sidePadding, slotW, minValidStart, closeMin, durMin, selStart, durationHours, onChange, dragMode, dismissHint]);

  // ── Drag & Handle Gesture Handlers ─────────────────────────────────────────
  const handlePointerDown = (mode: 'start' | 'end' | 'pan', e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dismissHint();
    setDragMode(mode);
    dragStartX.current = e.clientX;
    dragStartY.current = e.clientY;
    dragAxis.current = e.pointerType === 'mouse' ? 'h' : null;
    dragStartMin.current = selStart;
    dragDurMin.current = durMin;
    dragStartScroll.current = scrollRef.current?.scrollLeft ?? 0;
    lastClientX.current = e.clientX;
    frozenSlotW.current = slotW;
    activeDrag.current = mode;
    if (mode !== 'pan') startEdgeScroll();
  };

  // Holding a handle near either edge of the track scrolls it along, so a
  // session can be stretched or moved by hours in one continuous drag.
  const startEdgeScroll = () => {
    if (edgeRaf.current != null) cancelAnimationFrame(edgeRaf.current);
    const loop = () => {
      const outer = outerRef.current;
      const sc = scrollRef.current;
      if (!outer || !sc || !activeDrag.current) {
        edgeRaf.current = null;
        return;
      }
      const r = outer.getBoundingClientRect();
      const x = lastClientX.current;
      const zone = 56;
      let v = 0;
      if (x > r.right - zone) v = Math.min(16, ((x - (r.right - zone)) / zone) * 16);
      else if (x < r.left + zone) v = -Math.min(16, ((r.left + zone - x) / zone) * 16);
      if (v !== 0) {
        sc.scrollLeft += v;
        applyDragRef.current(x);
      }
      edgeRaf.current = requestAnimationFrame(loop);
    };
    edgeRaf.current = requestAnimationFrame(loop);
  };

  const clampTo = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  const applyDrag = (clientX: number) => {
    if (!activeDrag.current) return;
    const mode = activeDrag.current;
    const scrollNow = scrollRef.current?.scrollLeft ?? 0;
    const dx = clientX + scrollNow - (dragStartX.current + dragStartScroll.current);
    // Continuous: no rounding to a step while the finger is down.
    const deltaMin = (dx / slotW) * G;
    const s0 = dragStartMin.current;
    const d0 = dragDurMin.current;
    const e0 = s0 + d0;
    let next: { start: number; end: number };
    if (mode === 'start') {
      const lo = Math.max(minValidStart, e0 - maxDurMin);
      next = { start: clampTo(s0 + deltaMin, lo, e0 - minDurMin), end: e0 };
    } else if (mode === 'end') {
      const hi = Math.min(closeMin, s0 + maxDurMin);
      next = { start: s0, end: clampTo(e0 + deltaMin, s0 + minDurMin, hi) };
    } else {
      const st = clampTo(s0 + deltaMin, minValidStart, closeMin - d0);
      next = { start: st, end: st + d0 };
    }
    liveRef.current = next;
    setLive(next);
  };

  // Nearest allowed length (never an always-round-down) for a raw drag position.
  const snapLive = (l: { start: number; end: number }, mode: 'start' | 'end' | 'pan') => {
    if (mode === 'start') {
      const dur = snapDurationMin(l.end - l.start, minDurMin, Math.min(maxDurMin, l.end - minValidStart), onlyDurationsMinutes);
      return { start: l.end - dur, end: l.end, dur };
    }
    if (mode === 'end') {
      const dur = snapDurationMin(l.end - l.start, minDurMin, Math.min(maxDurMin, closeMin - l.start), onlyDurationsMinutes);
      return { start: l.start, end: l.start + dur, dur };
    }
    // Moving the whole bar never changes its length: use the length it started with,
    // not end - start (float subtraction leaves crumbs like 300.0000000000001).
    const dur = dragDurMin.current;
    const st = clampTo(Math.round(l.start / G) * G, minValidStart, closeMin - dur);
    return { start: st, end: st + dur, dur };
  };
  applyDragRef.current = applyDrag;

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragMode) return;
    lastClientX.current = e.clientX;
    const dx = e.clientX - dragStartX.current;
    if (dragAxis.current !== 'h') {
      const dy = e.clientY - dragStartY.current;
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        dragAxis.current = 'v';
        handlePointerUp(e);
        return;
      }
      dragAxis.current = 'h';
    }
    applyDrag(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (dragMode) {
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch (_) {}
      activeDrag.current = null;
      if (edgeRaf.current != null) cancelAnimationFrame(edgeRaf.current);
      edgeRaf.current = null;
      const l = liveRef.current;
      if (l) {
        const snapped = snapLive(l, dragMode);
        const so = minutesToTimeAndDayOffset(snapped.start);
        onChange(so.time, snapped.dur / 60, so.dayOffset);
        setSettling(true);
        if (settleTimer.current) clearTimeout(settleTimer.current);
        settleTimer.current = setTimeout(() => setSettling(false), 180);
      }
      liveRef.current = null;
      setLive(null);
      frozenSlotW.current = null;
      setDragMode(null);
      setTimeout(() => centerSelectionInViewport(), 50);
    }
  };

  // ── Availability Segments (Green = Available, Red = Booked, Grey = Past) ──
  const segments = useMemo(() => {
    const today = getTodayString();
    const nowMin =
      selectedDate === today
        ? new Date().getHours() * 60 + new Date().getMinutes()
        : -1;

    const list: { start: number; state: SegState; kind?: SegKind }[] = [];
    for (let m = openMin; m < closeMin; m += G) {
      let state: SegState = 'AVAILABLE';
      let kind: SegKind | undefined;
      if (nowMin >= 0 && m + G <= nowMin) {
        state = 'PAST';
      } else if (bookableUntilMin != null && m > bookableUntilMin) {
        state = 'LATER';
      } else {
        let totalOccupiedSeats = 0;
        const byKind: Partial<Record<SegKind, number>> = {};
        for (const bs of bookedSlots) {
          let bS = timeToMinutes(bs.startTime);
          let bE = timeToMinutes(bs.endTime);
          if (bE <= bS) bE += 1440;
          if (m < bE && m + G > bS) {
            totalOccupiedSeats += bs.seatsCount || 1;
            const k = bs.kind ?? 'online';
            byKind[k] = (byKind[k] ?? 0) + (bs.seatsCount || 1);
          }
        }
        if (totalOccupiedSeats + requestedSeats > totalSeats) {
          state = 'BOOKED';
          kind = (Object.entries(byKind) as [SegKind, number][]).sort((a, b) => b[1] - a[1])[0]?.[0];
        } else if (ownerView && totalOccupiedSeats > 0) {
          // Partly taken: still bookable, but the café sees what holds the other seats.
          kind = (Object.entries(byKind) as [SegKind, number][]).sort((a, b) => b[1] - a[1])[0]?.[0];
        }
      }
      list.push({ start: m, state, kind });
    }
    return list;
  }, [openMin, closeMin, selectedDate, bookedSlots, totalSeats, requestedSeats, G, bookableUntilMin, ownerView]);

  const bandRows = useMemo(() => {
    if (!priceBands?.length) return [];
    return priceBands.map((b, i) => {
      const s0 = timeToMinutes(b.start);
      let e0 = timeToMinutes(b.end);
      if (e0 <= s0) e0 += 1440;
      return { ...b, s0, e0, colour: BAND_COLOURS[i % BAND_COLOURS.length] };
    });
  }, [priceBands]);
  const bandAt = (m: number) =>
    bandRows.find((b) => (m >= b.s0 && m < b.e0) || (m - 1440 >= b.s0 && m - 1440 < b.e0) || (m + 1440 >= b.s0 && m + 1440 < b.e0));
  // The café always sees every state in the key, so the colours mean the same thing on every day.
  const kindsShown: SegKind[] = ownerView ? ['online', 'walkin', 'blocked'] : [];

  const isSelectionValid = useMemo(() => {
    if (selStart < minValidStart || selEnd > closeMin) return false;
    return segments
      .filter((s) => s.start >= selStart && s.start < selEnd)
      .every((s) => s.state === 'AVAILABLE');
  }, [selStart, selEnd, minValidStart, closeMin, segments]);

  const adjustDuration = (direction: 1 | -1) => {
    const allowed = allowedDurationsMin(minDurMin, maxDurMin, onlyDurationsMinutes);
    const currentIdx = allowed.indexOf(durMin);
    // durMin should always be one of `allowed` (it's derived from
    // durationHours, which onChange only ever sets to an allowed value) —
    // the -1 fallback only guards a stale/external durationHours prop.
    const idx = currentIdx === -1 ? (direction > 0 ? 0 : allowed.length - 1) : currentIdx + direction;
    const nextMin = allowed[Math.max(0, Math.min(allowed.length - 1, idx))];
    if (selStart + nextMin <= closeMin) {
      const { time, dayOffset } = minutesToTimeAndDayOffset(selStart);
      onChange(time, nextMin / 60, dayOffset);
    }
  };

  const [noSlotMsg, setNoSlotMsg] = useState<string | null>(null);
  useEffect(() => {
    setNoSlotMsg(null);
  }, [selectedDate, startTime, durationHours, requestedSeats]);

  // Earliest open window nearest the current pick. Tries the chosen length
  // first, then shorter allowed lengths, so it still finds something when the
  // day has no gap as long as the current selection.
  const findNextSlot = () => {
    const wanted = snapDurationMin(Math.max(minDurMin, durMin), minDurMin, maxDurMin, onlyDurationsMinutes);
    const lengths = allowedDurationsMin(minDurMin, maxDurMin, onlyDurationsMinutes).filter((m) => m <= wanted).reverse();
    for (const len of lengths) {
      let best: number | null = null;
      for (let m = minValidStart; m <= closeMin - len; m += G) {
        const ok = segments.filter((x) => x.start >= m && x.start < m + len).every((x) => x.state === 'AVAILABLE');
        if (ok && (best === null || Math.abs(m - selStart) < Math.abs(best - selStart))) best = m;
      }
      if (best !== null) {
        isUserScrolling.current = false;
        setNoSlotMsg(null);
        const { time, dayOffset } = minutesToTimeAndDayOffset(best);
        onChange(time, len / 60, dayOffset);
        return;
      }
    }
    setNoSlotMsg(
      requestedSeats > 1
        ? 'No open time on this day for that many players. Try another date or fewer players.'
        : 'No open time left on this day. Try another date.',
    );
  };

  const preview = live && dragMode ? snapLive(live, dragMode) : null;
  const headStart = preview ? preview.start : selStart;
  const headEnd = preview ? preview.end : selEnd;
  const headDur = preview ? preview.dur : durMin;
  const previewValid = preview
    ? preview.start >= minValidStart &&
      preview.end <= closeMin &&
      segments.filter((x) => x.start >= preview.start && x.start < preview.end).every((x) => x.state === 'AVAILABLE')
    : isSelectionValid;
  const ease = settling && !dragMode ? 'left 160ms ease-out, width 160ms ease-out' : undefined;

  const labelStepMinutes = slotW < 20 ? 120 : 60;

  // Calculate dynamic remaining seats for the currently selected time window (selStart to selEnd).
  // Shared with the seats-required stepper in the parent page via calculateWindowRemainingSeats
  // so the two can never show different numbers for the same selection.
  const activeWindowRemainingSeats = useMemo(
    () => calculateWindowRemainingSeats(totalSeats, bookedSlots, selStart, selEnd),
    [totalSeats, bookedSlots, selStart, selEnd]
  );

  const availabilityBadge = useMemo(() => {
    const seats = activeWindowRemainingSeats;
    if (seats === 0) return { text: 'Sold out', variant: 'sold_out' as const };
    // A one-station setup is always "last 1 seat": that's fake urgency, not news.
    if (totalSeats <= 1) return null;
    const noun = `${unitName}${seats > 1 ? 's' : ''}`;
    // The café's own view states the count; sales urgency is for players.
    if (ownerView) return { text: `${seats} ${noun} free`, variant: 'neutral' as const };
    // Nothing booked yet: "Only 2 seats!" is true of a small setup (that is all there is). "Last" is kept for when some are taken.
    if (seats >= totalSeats) {
      if (seats <= 4) return { text: `Only ${seats} ${noun}!`, variant: seats <= 2 ? ('critical' as const) : ('warning' as const) };
      return { text: `${seats} ${noun} free`, variant: 'neutral' as const };
    }
    if (seats <= 2) return { text: `Last ${seats} ${noun}!`, variant: 'critical' as const };
    if (seats <= 10) return { text: `Only ${seats} ${noun} left!`, variant: 'warning' as const };
    return { text: `${seats} ${noun} left`, variant: 'neutral' as const };
  }, [activeWindowRemainingSeats, totalSeats, unitName, ownerView]);

  const ticks = useMemo(() => {
    const list: { minutes: number; label: string; showLabel: boolean; isHour: boolean }[] = [];
    for (let m = openMin; m <= closeMin; m += 30) {
      const isHour = m % 60 === 0;
      const showLabel = m % labelStepMinutes === 0;
      list.push({
        minutes: m,
        label: formatPlayoTime(m),
        showLabel,
        isHour,
      });
    }
    return list;
  }, [openMin, closeMin, labelStepMinutes]);

  return (
    <div className="flex flex-col gap-0 select-none rounded-2xl border border-border/80 bg-card overflow-hidden">
      {/* ── Header band: when (the answer to "what am I booking?") and the length.
          The sky tint is the old checkout's, so the time reads as the card's title. ── */}
      <div className="flex items-center justify-between gap-2 border-b border-sky-200/70 bg-[#e0f2fe]/75 px-3.5 py-2">
        <div className="min-w-0">
          <p className="font-heading text-body-emphasis font-bold leading-tight text-text-primary tabular-nums">
            {formatRange(headStart, headEnd)}
          </p>
        </div>

        <div className="flex flex-shrink-0 items-center gap-1 rounded-full border border-border/60 bg-white px-1 shadow-sm">
          <button
            type="button"
            onClick={() => adjustDuration(-1)}
            disabled={durMin <= minDurMin}
            aria-label="Shorter session"
            className="flex h-11 w-11 -my-1.5 items-center justify-center rounded-full text-text-primary hover:bg-surface disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="inline-flex min-w-[52px] items-center justify-center gap-0.5 text-center font-heading text-body font-bold text-text-primary" aria-live="polite">
            {formatLength(headDur)}
            {/* Easter egg: a long session earns a little flame. */}
            {headDur >= 240 && (
              <Flame className="h-3 w-3 text-primary animate-in zoom-in-50 duration-300" aria-label="Marathon session" />
            )}
          </span>
          <button
            type="button"
            onClick={() => adjustDuration(1)}
            disabled={selEnd + G > closeMin || durMin >= maxDurMin}
            aria-label="Longer session"
            className="flex h-11 w-11 -my-1.5 items-center justify-center rounded-full text-text-primary hover:bg-surface disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* ── Pattern Legend — the track below differentiates Available/Booked/Past
          by fill pattern (solid/hatch/dotted), not color alone; spell that out
          for sighted users who'd otherwise have no way to learn what the
          patterns mean, since the patterns alone aren't self-explanatory. ── */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 pt-2 pb-0">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary" aria-hidden="true">
          <span className="h-1.5 w-4 rounded-full" style={{ backgroundColor: '#22c55e' }} />
          {confirmedSlot ? 'Confirmed free' : 'Available'}
        </span>
        {confirmedSlot && (
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary" aria-hidden="true">
            <span className="h-1.5 w-4 rounded-full" style={{ backgroundColor: '#f59e0b' }} />
            Ask first
          </span>
        )}
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary" aria-hidden="true">
          <span
            className="h-1.5 w-4 rounded-full"
            style={{
              backgroundColor: '#ef4444',
              backgroundImage:
                'repeating-linear-gradient(135deg, rgba(255,255,255,0.9) 0, rgba(255,255,255,0.9) 1.5px, transparent 0, transparent 4px)',
            }}
          />
          {ownerView ? 'Booked online' : 'Booked'}
        </span>
        {kindsShown.filter((k) => k !== 'online').map((k) => (
          <span key={k} className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary" aria-hidden="true">
            <span className="h-1.5 w-4 rounded-full" style={KIND_STYLE[k]} />
            {KIND_LABEL[k]}
          </span>
        ))}
        {segments.some((x) => x.state === 'LATER') && (
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary" aria-hidden="true">
            <span className="h-1.5 w-4 rounded-full border border-dashed border-gray-400 bg-gray-100" />
            Not open yet
          </span>
        )}
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary" aria-hidden="true">
          <span
            className="h-1.5 w-4 rounded-full"
            style={{
              backgroundColor: '#d1d5db',
              backgroundImage:
                'repeating-linear-gradient(90deg, rgba(107,114,128,0.9) 0, rgba(107,114,128,0.9) 1.5px, transparent 0, transparent 5px)',
            }}
          />
          Past
        </span>
        {/* Seats left for this exact window, beside the key it relates to. */}
        {availabilityBadge && (
          <span
            className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold leading-tight ${
              availabilityBadge.variant === 'sold_out'
                ? 'bg-gray-200 text-gray-600'
                : availabilityBadge.variant === 'critical'
                ? 'bg-red-100 text-red-700'
                : availabilityBadge.variant === 'warning'
                ? 'bg-amber-100 text-amber-800'
                : 'bg-gray-100 text-gray-600'
            }`}
          >
            {availabilityBadge.text}
          </span>
        )}
      </div>

      {bandRows.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 pt-1.5" aria-label="Prices by time">
          {bandRows.map((b) => (
            <span key={`${b.start}-${b.end}`} className="flex items-center gap-1.5 text-[11px] font-semibold text-text-secondary">
              <span className="h-1.5 w-4 rounded-full" style={{ backgroundColor: b.colour }} />
              {formatPlayoTime(b.s0)}–{formatPlayoTime(b.e0)} ₹{b.perHour}/hr{b.minHours ? ` · min ${b.minHours} hr` : ''}
            </span>
          ))}
        </div>
      )}

      {/* ── Dynamic Timeline Canvas (100% Unified Coordinates) ── */}
      <div ref={outerRef} className="relative overflow-hidden bg-white pt-3 pb-2" style={{ height: 90 }}>
        {/* Soft fades at both edges: there's more day off-screen, swipe for it. */}
        <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-[25] w-8" style={{ background: 'linear-gradient(90deg, #ffffff, rgba(255,255,255,0))' }} />
        <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-[25] w-8" style={{ background: 'linear-gradient(270deg, #ffffff, rgba(255,255,255,0))' }} />
        {/* One-time coachmark, sitting right on the slider it explains —
            the only unfamiliar control on this page. Gone after 4s or on
            the first touch of the timeline. */}
        {showHint && (
          <button
            type="button"
            onClick={dismissHint}
            role="status"
            aria-label="Swipe left or right to pick your time. Tap to dismiss."
            className="absolute left-1/2 bottom-1 z-30 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-secondary px-3 py-1.5 text-[12px] font-semibold text-white shadow-float animate-in fade-in"
          >
            <Move className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
            Swipe left or right to pick your time
          </button>
        )}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="absolute inset-0 overflow-x-auto overflow-y-hidden scrollbar-hide"
          // overscrollBehaviorX: without this, dragging near either edge of
          // this horizontal scroller gets misread by mobile Safari/Chrome as
          // the browser's own edge-swipe back/forward gesture, popping the
          // nav chrome up mid-drag.
          // touchAction 'pan-x pan-y': the browser locks each gesture to one
          // axis — sideways scrolls the timeline, up/down scrolls the page.
          // ('pan-x' alone swallowed vertical swipes over the slider, so the
          // page wouldn't scroll.) The content is 84px inside a 90px box
          // with overflow-y hidden, so there is nothing to rubber-band.
          style={{ WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain', touchAction: 'pan-x pan-y' }}
        >
          <div
            style={{ width: trackWidthPx + sidePadding * 2, height: 84, position: 'relative' }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            {/* Price windows: a thin coloured strip over the hours each one covers. */}
            {bandRows.length > 0 &&
              segments.map((seg) => {
                const b = bandAt(seg.start);
                if (!b) return null;
                return (
                  <div
                    key={`band-${seg.start}`}
                    aria-hidden
                    style={{ position: 'absolute', left: sidePadding + ((seg.start - openMin) / G) * slotW, width: slotW, top: 2, height: 4, backgroundColor: b.colour, opacity: 0.85, pointerEvents: 'none' }}
                  />
                );
              })}

            {/* Playo Time Labels ("7 AM", "9 AM", "11 AM", "1 PM") */}
            {ticks.map(({ minutes, label, showLabel }) => {
              if (!showLabel) return null;
              return (
                <div
                  key={minutes}
                  style={{
                    position: 'absolute',
                    left: minToPx(minutes),
                    top: 10,
                    transform: 'translateX(-50%)',
                    fontSize: 11,
                    fontWeight: 700,
                    color: '#374151',
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none',
                  }}
                >
                  {label}
                </div>
              );
            })}

            {/* Vertical Tick Notch Lines */}
            {ticks.map(({ minutes, isHour }) => (
              <div
                key={minutes}
                style={{
                  position: 'absolute',
                  left: minToPx(minutes),
                  top: isHour ? 30 : 34,
                  width: isHour ? 1.5 : 1,
                  height: isHour ? 10 : 5,
                  backgroundColor: isHour ? '#6b7280' : '#d1d5db',
                  pointerEvents: 'none',
                }}
              />
            ))}

            {/* Baseline Track Line at y=42: Available / Booked / Past — each
                state also gets its own fill pattern (solid / diagonal hatch /
                dotted), not just a different color, so the state still reads
                for colorblind users or under bad sunlight glare. */}
            <div
              role="group"
              aria-label="Slot availability"
              style={{ position: 'absolute', top: 42, left: sidePadding, width: trackWidthPx, height: 3 }}
            >
              {segments.map((seg) => {
                const x = ((seg.start - openMin) / G) * slotW;
                let style: React.CSSProperties = {
                  backgroundColor: '#22c55e', // Available: solid green
                };
                let stateLabel = 'Available';
                const askFirst =
                  confirmedSlot != null && seg.state === 'AVAILABLE' && !(
                    selectedDate === confirmedSlot.date &&
                    seg.start >= timeToMinutes(confirmedSlot.start) &&
                    seg.start < timeToMinutes(confirmedSlot.start) + Math.round(confirmedSlot.hours * 60)
                  );
                if (askFirst) {
                  style = { backgroundColor: '#f59e0b' };
                  stateLabel = 'Ask first, we check with the café';
                } else if (seg.state === 'BOOKED') {
                  style = KIND_STYLE[ownerView ? seg.kind ?? 'online' : 'online'];
                  stateLabel = ownerView ? `Full, ${KIND_LABEL[seg.kind ?? 'online'].toLowerCase()}` : 'Booked';
                } else if (seg.state === 'LATER') {
                  style = { backgroundColor: '#f3f4f6', backgroundImage: 'repeating-linear-gradient(90deg, #9ca3af 0, #9ca3af 3px, transparent 0, transparent 6px)' };
                  stateLabel = 'Not open for online booking yet';
                } else if (ownerView && seg.kind) {
                  // Partly taken: green below, a thin mark of what holds the other seats.
                  style = { backgroundColor: '#22c55e', boxShadow: `inset 0 -2px 0 ${seg.kind === 'walkin' ? '#8b5cf6' : seg.kind === 'blocked' ? '#6b7280' : '#ef4444'}` };
                  stateLabel = `Some seats free, some ${KIND_LABEL[seg.kind].toLowerCase()}`;
                } else if (seg.state === 'PAST') {
                  style = {
                    backgroundColor: '#d1d5db',
                    backgroundImage:
                      'repeating-linear-gradient(90deg, rgba(107,114,128,0.9) 0, rgba(107,114,128,0.9) 1.5px, transparent 0, transparent 5px)',
                  };
                  stateLabel = 'Past';
                }

                return (
                  <div
                    key={seg.start}
                    role="img"
                    aria-label={`${formatMinutesTo12h(seg.start)} to ${formatMinutesTo12h(seg.start + G)}: ${stateLabel}`}
                    style={{
                      position: 'absolute',
                      left: x,
                      width: slotW,
                      top: 0,
                      height: 4,
                      borderRadius: 1,
                      ...style,
                    }}
                  />
                );
              })}
            </div>

            {/* GREYISH STRIPED SELECTION OVERLAY (Replaces green line for selected interval) —
                the outer div is the drag hit target, sized well past the thin visible bar
                (same padded-hit-target trick as the two handles below) so thumbs on small
                screens don't have to land on a precise 7px line to pan the selection. */}
            <div
              onPointerDown={(e) => handlePointerDown('pan', e)}
              style={{
                position: 'absolute',
                transition: ease, left: shownStartPx,
                width: shownEndPx - shownStartPx,
                top: 14,
                height: 60,
                display: 'flex',
                alignItems: 'center',
                zIndex: 12,
                cursor: 'grab',
                touchAction: 'pan-y',
              }}
            >
              <div
                style={{
                  width: '100%',
                  height: 7,
                  // The café's picked hours are a plain bar, so they never look like a striped booking.
                  backgroundColor: ownerView ? '#111827' : '#ffffff',
                  backgroundImage: ownerView
                    ? 'none'
                    : 'repeating-linear-gradient(135deg, #374151 0, #374151 3px, #e5e7eb 0, #e5e7eb 7px)',
                  borderRadius: 2,
                  border: previewValid ? '1px solid #374151' : '1px solid #ef4444',
                }}
              />
            </div>

            {/* Left handle (Renders EXACTLY at startPx = minToPx(selStart)) — a 56px
                touch target wrapping a visible 26px thumb, so a thumb can land
                near the dot and drag it freely instead of needing to hit it
                precisely. (A 44x36 target was tried: touches that missed it
                scrolled the day instead, which snaps in whole steps.) */}
            <div
              onPointerDown={(e) => handlePointerDown('start', e)}
              style={{
                position: 'absolute',
                transition: ease, left: shownStartPx,
                top: 46,
                transform: 'translate(-50%, -50%)',
                zIndex: 20,
                cursor: 'ew-resize',
                touchAction: 'pan-y',
                width: 56,
                height: 56,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: '50%',
                  background: '#ffffff',
                  border: `2.5px solid ${dragMode === 'start' ? '#2563eb' : '#374151'}`,
                  boxShadow: '0 2px 6px rgba(0,0,0,0.18)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg width="8" height="10" viewBox="0 0 8 10">
                  <path d="M5.5 0v10M2.5 0v10" stroke={dragMode === 'start' ? '#2563eb' : '#374151'} strokeWidth="1.3" strokeLinecap="round" />
                </svg>
              </div>
            </div>

            {/* Right handle (Renders EXACTLY at endPx = minToPx(selEnd)) */}
            <div
              onPointerDown={(e) => handlePointerDown('end', e)}
              style={{
                position: 'absolute',
                transition: ease, left: shownEndPx,
                top: 46,
                transform: 'translate(-50%, -50%)',
                zIndex: 20,
                cursor: 'ew-resize',
                touchAction: 'pan-y',
                width: 56,
                height: 56,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: '50%',
                  background: '#ffffff',
                  border: `2.5px solid ${dragMode === 'end' ? '#2563eb' : '#374151'}`,
                  boxShadow: '0 2px 6px rgba(0,0,0,0.18)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg width="8" height="10" viewBox="0 0 8 10">
                  <path d="M5.5 0v10M2.5 0v10" stroke={dragMode === 'end' ? '#2563eb' : '#374151'} strokeWidth="1.3" strokeLinecap="round" />
                </svg>
              </div>
            </div>

            {/* Thin Connecting Line between the two ▲ arrows */}
            <div
              style={{
                position: 'absolute',
                transition: ease, left: shownStartPx,
                width: shownEndPx - shownStartPx,
                top: 50,
                height: 1.5,
                backgroundColor: '#374151',
                zIndex: 15,
                pointerEvents: 'none',
              }}
            />
          </div>
        </div>
      </div>

      {/* Validation Warning & Recommendation Banner */}
      {!isSelectionValid && (
        <div className="mt-3 p-3.5 rounded-2xl bg-error/10 border border-error/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-caption text-error">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
            <span>This time overlaps with an existing booking or closed hours.</span>
          </div>
          <button
            type="button"
            onClick={findNextSlot}
            className="btn-depth flex items-center gap-1 px-3 py-1.5 rounded-xl bg-error text-white font-semibold text-caption hover:bg-error/90 transition-all flex-shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Find Open Slot
          </button>
        </div>
      )}
      {noSlotMsg && (
        <p role="status" className="mx-3 mb-3 mt-2 text-caption font-medium text-error">
          {noSlotMsg}
        </p>
      )}
      {children && <div className="border-t border-border/70 px-3.5 py-2">{children}</div>}
    </div>
  );
}
