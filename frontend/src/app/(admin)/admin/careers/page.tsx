'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileText, Mail, MessageCircle, Phone } from 'lucide-react';
import { getApplications, openResume, updateApplication, type ApplicationRow, type ApplicationStatus } from '@/lib/api/careers';
import { Card, CardContent, EmptyState, ErrorState, PageSpinner } from '@/components/ui';

const STATUS: { value: ApplicationStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'interview', label: 'Interview' },
  { value: 'hired', label: 'Hired' },
  { value: 'rejected', label: 'Rejected' },
];
const LEVEL = { native: 'Native', fluent: 'Fluent', basic: 'Basic' } as const;

function Application({ r }: { r: ApplicationRow }) {
  const qc = useQueryClient();
  const [note, setNote] = useState(r.adminNote ?? '');
  const [opening, setOpening] = useState(false);
  const save = useMutation({
    mutationFn: (body: { status?: ApplicationStatus; adminNote?: string }) => updateApplication(r.id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'careers'] }),
  });
  const phone = r.phone.replace(/\D/g, '');
  const chip = 'inline-flex h-10 items-center gap-1.5 rounded-lg border border-border px-3 font-semibold';

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-text-primary">{r.name}</p>
            <p className="text-caption text-text-secondary">
              {r.roleTitle} · {r.city} · {new Date(r.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              {r.source ? ` · ${r.source}` : ''}
            </p>
          </div>
          <select
            aria-label={`Status of ${r.name}`}
            value={r.status}
            onChange={(e) => save.mutate({ status: e.target.value as ApplicationStatus })}
            className="h-10 rounded-lg border border-border bg-card px-3 text-body"
          >
            {STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>

        <p className="text-caption font-semibold text-text-primary">
          English: {LEVEL[r.englishLevel]} · Hindi: {LEVEL[r.hindiLevel]} · Telugu: {r.knowsTelugu ? 'Yes' : 'No'}
        </p>
        <p className="whitespace-pre-wrap text-body text-text-secondary">{r.why}</p>

        <div className="flex flex-wrap gap-2 text-body">
          <button type="button" disabled={opening} onClick={async () => { setOpening(true); try { await openResume(r.id); } finally { setOpening(false); } }} className={`${chip} bg-primary text-white border-primary`}>
            <FileText className="h-4 w-4" aria-hidden /> {opening ? 'Opening...' : 'View résumé (PDF)'}
          </button>
          <a href={`tel:${r.phone}`} className={chip}><Phone className="h-4 w-4" aria-hidden /> {r.phone}</a>
          <a href={`https://wa.me/${phone}?text=${encodeURIComponent(`Hi ${r.name.split(' ')[0]}, it’s KHEL-O. Thanks for applying for ${r.roleTitle}. `)}`} target="_blank" rel="noopener noreferrer" className={chip}>
            <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
          </a>
          <a href={`mailto:${r.email}`} className={chip}><Mail className="h-4 w-4" aria-hidden /> {r.email}</a>
          {r.linkedinUrl && (
            <a href={r.linkedinUrl} target="_blank" rel="noopener noreferrer" className={chip}><ExternalLink className="h-4 w-4" aria-hidden /> LinkedIn</a>
          )}
        </div>

        <div className="flex gap-2">
          <input
            aria-label={`Note about ${r.name}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Private note (how the call went)"
            maxLength={2000}
            className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-body"
          />
          <button type="button" onClick={() => save.mutate({ adminNote: note })} disabled={save.isPending || note === (r.adminNote ?? '')} className="h-10 rounded-lg border border-border px-4 font-semibold disabled:opacity-50">
            Save
          </button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function AdminCareersPage() {
  const [filter, setFilter] = useState<ApplicationStatus | 'all'>('new');
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['admin', 'careers'], queryFn: getApplications, staleTime: 30_000 });

  if (isLoading) return <PageSpinner label="Loading applications" />;
  if (isError || !data) return <ErrorState title="Couldn't load applications" message={(error as Error)?.message || 'Failed to fetch.'} onRetry={() => refetch()} />;

  const rows = data.items.filter((r) => filter === 'all' || r.status === filter);
  const count = (s: ApplicationStatus) => data.items.filter((r) => r.status === s).length;

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div>
        <h1 className="font-heading text-h2 text-text-primary lg:text-h1">Careers</h1>
        <p className="mt-0.5 text-body text-text-secondary">Applications from the Careers page, with résumés. {data.total} in total.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {[{ value: 'all' as const, label: `All (${data.total})` }, ...STATUS.map((s) => ({ value: s.value, label: `${s.label} (${count(s.value)})` }))].map((c) => (
          <button
            key={c.value}
            onClick={() => setFilter(c.value)}
            className={`rounded-full border px-3 py-1 text-caption font-semibold transition-colors ${filter === c.value ? 'border-primary bg-primary/10 text-primary' : 'border-border text-text-secondary hover:bg-surface'}`}
          >
            {c.label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <EmptyState title="Nothing here" description="No applications in this view." />
      ) : (
        <ul className="flex flex-col gap-3">{rows.map((r) => <li key={r.id}><Application r={r} /></li>)}</ul>
      )}
    </div>
  );
}
