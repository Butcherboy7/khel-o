'use client';

import { useState } from 'react';
import { TournamentPassCards } from '@/components/customer/TournamentPassCards';
import { useQuery } from '@tanstack/react-query';
import { Calendar, CalendarX, AlertCircle } from 'lucide-react';
import { listBookings } from '@/lib/api/bookings';
import { queryKeys } from '@/hooks/queries/keys';
import { BookingCard } from '@/components/customer/BookingCard';
import { DropPassCard } from '@/components/customer/DropPassCard';
import { listMyDropPasses } from '@/lib/api/drops';
import { SkeletonBookingRow, ErrorState, EmptyState, Button } from '@/components/ui';
import type { BookingStatus } from '@/types';

// Only for the true "no bookings ever" empty state (the 'all' tab) — a
// filtered tab like "no cancelled bookings" isn't the moment for a joke,
// that's just a normal, boring, good outcome. One is picked per mount via
// useState's lazy initializer so it doesn't reshuffle on every re-render.
const NO_BOOKINGS_LINES = [
  "Your booking history is emptier than a café at 6 AM on a Monday.",
  "Achievement unlocked: Professional Not-Booking-Anything.",
  "This tab is quieter than a controller with dead batteries.",
  "404: Bookings not found. Your gaming era hasn't started yet.",
  "Even NPCs have more scheduled activities than this right now.",
];

export default function BookingsListPage() {
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [noBookingsLine] = useState(
    () => NO_BOOKINGS_LINES[Math.floor(Math.random() * NO_BOOKINGS_LINES.length)]
  );

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.bookings.list({
      status: selectedStatus !== 'all' ? (selectedStatus as BookingStatus) : undefined,
    }),
    queryFn: () =>
      listBookings({
        status: selectedStatus !== 'all' ? (selectedStatus as BookingStatus) : undefined,
      }),
    staleTime: 0, // Always fresh
  });

  // Launch-drop reservations live here too, so a reserved seat is never "lost".
  const { data: dropPassData, isLoading: passesLoading } = useQuery({
    queryKey: ['drop-passes'],
    queryFn: listMyDropPasses,
    staleTime: 0,
  });
  const dropPasses = (dropPassData ?? []).filter((p) => {
    if (selectedStatus === 'all') return true;
    if (selectedStatus === 'cancelled') return p.status === 'refunded' || p.status === 'given_away';
    return p.status === selectedStatus;
  });

  const rawBookings = data?.items || [];
  const bookings = rawBookings.filter((b) => {
    if (selectedStatus === 'all') return true;
    return b.status === selectedStatus;
  });

  return (
    <div className="flex flex-col gap-6 w-full pb-12">
      {/* Header */}
      <div>
        <h1 className="font-heading text-h1 text-text-primary">My Booking Passes</h1>
        <p className="text-body text-text-secondary mt-0.5">
          View your upcoming sessions, access QR check-in passes, and track history.
        </p>
      </div>
      <TournamentPassCards where="bookings" />

      {/* Filter Tabs — edge-fades on the trailing side hint that the row
          scrolls horizontally, since tabs otherwise clip mid-word at the
          viewport edge with no visual cue (same pattern as the homepage
          filter chip row). */}
      <div className="relative border-b border-border/60 pb-4">
        <div
          className="flex items-center gap-2 overflow-x-auto overscroll-x-contain scrollbar-hide"
          style={{ maskImage: 'linear-gradient(to right, black 92%, transparent)', WebkitMaskImage: 'linear-gradient(to right, black 92%, transparent)' }}
        >
          {[
            { id: 'all', label: 'All Passes' },
            { id: 'confirmed', label: 'Upcoming' },
            { id: 'checked_in', label: 'Active Session' },
            { id: 'completed', label: 'Completed' },
            { id: 'cancelled', label: 'Cancelled' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSelectedStatus(tab.id)}
              className={`min-h-[44px] px-4 rounded-full text-caption font-bold flex-shrink-0 transition active:scale-95 ${
                selectedStatus === tab.id
                  ? 'bg-primary text-white shadow-float'
                  : 'bg-surface text-text-secondary border border-border/80 hover:border-primary/30 hover:text-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4-State System Content */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 xl:grid-cols-3 [&>*:only-child]:col-span-full">
        {dropPasses.map((p) => (
          <DropPassCard key={p.id} pass={p} />
        ))}

        {(isLoading || passesLoading) && dropPasses.length === 0 && (
          <>
            <SkeletonBookingRow />
            <SkeletonBookingRow />
            <SkeletonBookingRow />
          </>
        )}

        {isError && (
          <ErrorState
            title="Failed to load bookings"
            message={(error as Error)?.message || 'Could not fetch your bookings.'}
            onRetry={() => refetch()}
          />
        )}

        {!isLoading && !passesLoading && !isError && bookings.length === 0 && dropPasses.length === 0 && (
          <EmptyState
            title={selectedStatus !== 'all' ? 'Nothing here' : 'No bookings yet'}
            description={
              selectedStatus !== 'all'
                ? `You don't have any ${selectedStatus.replace('_', ' ')} bookings.`
                : noBookingsLine
            }
            icon={<CalendarX className="h-7 w-7 text-primary" />}
            actionLabel="Explore Gaming Cafés"
            onAction={() => (window.location.href = '/')}
          />
        )}

        {!isLoading && !isError && bookings.length > 0 && (
          <div className="contents">
            {bookings.map((booking) => (
              <BookingCard key={booking.id} booking={booking} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
