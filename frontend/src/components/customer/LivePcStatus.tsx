'use client';

/**
 * Free PCs right now, asked from the café's own software (CafeSynk) each time the
 * page is opened. Logged-in visitors only; nothing is cached or polled.
 */
import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BottomSheet, Button, Skeleton } from '@/components/ui';
import { getPcStatus } from '@/lib/api/cafes';
import { useAuthStore } from '@/store/authStore';

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });

export function LivePcStatus({ cafeId }: { cafeId: string }) {
  const userId = useAuthStore((s) => s.user?.id);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['pc-status', cafeId, userId],
    queryFn: () => getPcStatus(cafeId),
    enabled: isAuthenticated,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  const box = 'flex flex-col gap-2 rounded-2xl border border-border bg-card p-3';

  if (!isAuthenticated) {
    return (
      <div className={box} data-testid="pc-status">
        <p className="text-caption text-text-secondary">See how many PCs are free right now.</p>
        <Link
          href={`/login?redirect=${encodeURIComponent(pathname)}`}
          className="flex min-h-11 items-center justify-center rounded-xl bg-secondary text-btn font-semibold text-white"
        >
          Log in to see live PCs
        </Link>
      </div>
    );
  }

  if (isFetching && !data) {
    return (
      <div className={box} data-testid="pc-status" role="status">
        <p className="text-caption text-text-secondary">Checking PCs at the caf&eacute;&hellip;</p>
        <Skeleton className="h-6 w-2/3" />
      </div>
    );
  }

  if (data?.status === 'closed') {
    return (
      <div className={box} data-testid="pc-status">
        <p className="text-caption text-text-secondary">The caf&eacute; is closed now. Live PC status shows during opening hours.</p>
      </div>
    );
  }

  if (isError || !data || data.status !== 'ok') {
    return (
      <div className={box} data-testid="pc-status">
        <p className="text-caption font-semibold text-warning">Live PC status isn&rsquo;t available right now.</p>
        <p className="text-caption text-text-secondary">You can still pick a time and book.</p>
        <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className={box} data-testid="pc-status">
      <div className="flex items-baseline justify-between gap-2">
        <p className={`text-body-emphasis font-semibold ${data.free ? 'text-success' : 'text-warning'}`}>
          <span className="font-data text-h1">{data.free}</span> of {data.total} PCs free now
        </p>
        <span className="flex-shrink-0 text-[11px] text-text-secondary">as of {time(data.asOf)}</span>
      </div>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        See which PCs are free
      </Button>

      <BottomSheet
        isOpen={open}
        onClose={() => setOpen(false)}
        title="PCs right now"
        description={`${data.free} free \u00b7 ${(data.total ?? 0) - (data.free ?? 0)} taken \u00b7 as of ${time(data.asOf)}`}
      >
        <ul className="grid grid-cols-7 gap-1.5">
          {data.pcs.map((pc) => (
            <li
              key={pc.number}
              aria-label={`PC ${pc.number} ${pc.free ? 'free' : 'taken'}`}
              className={`flex h-10 items-center justify-center rounded-lg border-2 font-data text-caption font-bold ${
                pc.free ? 'border-success text-success' : 'border-secondary bg-secondary text-white'
              }`}
            >
              {pc.number}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-caption text-text-secondary">
          Green is free, dark is taken. This can change before you arrive and doesn&rsquo;t hold a PC.
        </p>
        <Button variant="outline" className="mt-3 w-full" onClick={() => void refetch()} disabled={isFetching}>
          {isFetching ? 'Checking\u2026' : 'Refresh'}
        </Button>
      </BottomSheet>
    </div>
  );
}
