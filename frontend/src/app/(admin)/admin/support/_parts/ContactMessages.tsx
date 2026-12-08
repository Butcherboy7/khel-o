'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Mail, RotateCcw } from 'lucide-react';
import { listContactMessages, setContactMessageStatus } from '@/lib/api/admin';

/** Messages from the public contact form. They are saved here, so nothing depends on the email arriving. */
export function ContactMessages() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery({ queryKey: ['admin', 'contact-messages'], queryFn: listContactMessages, staleTime: 15_000 });
  const [filter, setFilter] = useState<'new' | 'handled' | 'all'>('new');
  const set = useMutation({
    mutationFn: (v: { id: string; status: 'new' | 'handled' }) => setContactMessageStatus(v.id, v.status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
  const all = data?.items ?? [];
  const rows = all.filter((m) => filter === 'all' || m.status === filter);
  const count = (s: string) => all.filter((m) => s === 'all' || m.status === s).length;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-caption text-text-secondary">Messages sent from the contact page on the website. Reply by email, then mark handled.</p>
      <div className="flex flex-wrap gap-1.5">
        {(['new', 'handled', 'all'] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-full px-3 py-1.5 text-caption font-bold ${filter === f ? 'bg-primary text-white' : 'border border-border text-text-secondary'}`}>
            {f === 'new' ? 'To answer' : f[0].toUpperCase() + f.slice(1)} · {count(f)}
          </button>
        ))}
      </div>
      {isLoading && <p className="text-body text-text-secondary">Loading…</p>}
      {isError && <p className="text-body text-error">Could not load messages.</p>}
      {!isLoading && !isError && rows.length === 0 && <p className="text-body text-text-secondary">Nothing here.</p>}
      <div className="flex flex-col gap-3">
        {rows.map((m) => (
          <div key={m.id} className="flex flex-col gap-1.5 rounded-2xl border border-border p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="font-heading text-body-emphasis font-bold text-text-primary">{m.name}</p>
              <span className="flex-shrink-0 text-caption text-text-secondary">{new Date(m.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {m.category}</span>
            </div>
            <p className="whitespace-pre-wrap break-words text-body text-text-primary">{m.message}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <a href={`mailto:${m.email}?subject=${encodeURIComponent('Re: your message to KHEL-O')}`} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-caption font-bold text-text-primary">
                <Mail className="h-3.5 w-3.5" aria-hidden /> {m.email}
              </a>
              {m.status === 'new' ? (
                <button type="button" onClick={() => set.mutate({ id: m.id, status: 'handled' })} className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-caption font-bold text-white">
                  <Check className="h-3.5 w-3.5" aria-hidden /> Mark handled
                </button>
              ) : (
                <button type="button" onClick={() => set.mutate({ id: m.id, status: 'new' })} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-caption font-bold text-text-secondary">
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reopen
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
