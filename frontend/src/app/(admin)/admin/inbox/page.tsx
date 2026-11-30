'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, PartyPopper } from 'lucide-react';
import { getAdminInbox, type InboxGroup } from '@/lib/api/adminInbox';
import { ErrorState, PageSpinner } from '@/components/ui';

const ago = (iso: string | null) => {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} hr ago`;
  return `${Math.round(m / 1440)} d ago`;
};

function Group({ g }: { g: InboxGroup }) {
  const more = g.count - g.items.length;
  return (
    <section className="flex flex-col rounded-2xl border border-border bg-card shadow-card" aria-labelledby={`inbox-${g.key}`}>
      <Link href={g.href} className="flex items-start justify-between gap-3 rounded-t-2xl px-4 py-3 hover:bg-surface">
        <div className="min-w-0">
          <h2 id={`inbox-${g.key}`} className="font-heading text-body-emphasis font-bold text-text-primary">{g.label}</h2>
          <p className="text-caption text-text-secondary">{g.hint}</p>
        </div>
        <span className="flex flex-none items-center gap-1">
          <span className={`inline-flex min-w-[28px] items-center justify-center rounded-full px-2 py-0.5 text-caption font-bold ${g.count > 0 ? 'bg-error text-white' : 'bg-surface text-text-secondary'}`}>
            {g.count}
          </span>
          <ChevronRight className="h-4 w-4 text-text-secondary" aria-hidden />
        </span>
      </Link>
      {g.items.length > 0 ? (
        <ul className="divide-y divide-border border-t border-border">
          {g.items.map((it, i) => (
            <li key={i}>
              <Link href={it.href} className="flex items-start justify-between gap-3 px-4 py-2.5 hover:bg-surface">
                <span className="min-w-0">
                  <span className="block truncate text-body font-semibold text-text-primary">{it.title}</span>
                  <span className="block truncate text-caption text-text-secondary">{it.subtitle}</span>
                </span>
                <span className="flex-none whitespace-nowrap pt-0.5 text-caption text-text-secondary">{ago(it.at)}</span>
              </Link>
            </li>
          ))}
          {more > 0 && (
            <li>
              <Link href={g.href} className="block rounded-b-2xl px-4 py-2.5 text-caption font-bold text-primary-dark hover:bg-surface">
                See {more} more
              </Link>
            </li>
          )}
        </ul>
      ) : (
        <p className="border-t border-border px-4 py-3 text-caption text-text-secondary">Nothing waiting.</p>
      )}
    </section>
  );
}

/** Everything waiting on you, grouped by what it is. The busiest queues sit first. */
export default function AdminInboxPage() {
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['admin', 'inbox'], queryFn: getAdminInbox, refetchInterval: 30_000 });

  return (
    <div className="flex flex-col gap-4 pb-12">
      <div>
        <h1 className="font-heading text-h2 font-bold text-text-primary">Inbox</h1>
        <p className="text-body text-text-secondary">
          {data ? (data.total > 0 ? `${data.total} ${data.total === 1 ? 'thing is' : 'things are'} waiting on you.` : 'You are all caught up.') : 'What is waiting on you.'}
        </p>
      </div>
      {isLoading ? (
        <PageSpinner label="Loading inbox" />
      ) : isError || !data ? (
        <ErrorState title="Couldn't load the inbox" message={(error as Error)?.message || 'Failed to fetch.'} onRetry={() => refetch()} />
      ) : (
        <>
          {data.total === 0 && (
            <p className="flex items-center gap-2 rounded-2xl bg-success/10 px-4 py-3 text-body font-semibold text-text-primary">
              <PartyPopper className="h-5 w-5 text-success" aria-hidden /> Nothing is waiting. Go and pitch a café.
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {data.groups.map((g) => <Group key={g.key} g={g} />)}
          </div>
        </>
      )}
    </div>
  );
}
