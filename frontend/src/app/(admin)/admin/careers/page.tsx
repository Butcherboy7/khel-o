'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, FileText, Mail, MessageCircle, Phone } from 'lucide-react';
import { getApplications, getLetter, getVisitors, openResume, resendAssignment, updateApplication, VIDEO_ITEMS, type ApplicationRow, type ApplicationStatus, type VideoKey, type VisitorRow } from '@/lib/api/careers';
import { openLinkedIn } from '@/lib/linkedinLink';
import { Card, CardContent, EmptyState, ErrorState, PageSpinner } from '@/components/ui';

const STATUS: { value: ApplicationStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'interview', label: 'Interview' },
  { value: 'hired', label: 'Hired' },
  { value: 'rejected', label: 'Rejected' },
];
function FitBadge({ score, label }: { score: number | null; label: string | null }) {
  if (score === null) return null;
  const tone = score >= 70 ? 'bg-success/15 text-success' : score >= 50 ? 'bg-primary/10 text-primary' : score >= 30 ? 'bg-warning/15 text-text-primary' : 'bg-surface text-text-secondary';
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-caption font-bold ${tone}`}>{score}/100 · {label}</span>;
}

const STAGE: Record<VisitorRow['stage'], string> = { opened: 'Opened only', started: 'Started the form', lead: 'Gave contact details', left: 'Left half-way', applied: 'Applied' };

function nextStep(r: ApplicationRow): string {
  if (r.status === 'rejected') return 'Nothing. This person is rejected.';
  if (r.videoUrl) return r.videoScore === null ? 'Watch the video, then give the five scores below.' : 'Scored. Set the status below (Shortlisted, Interview or Rejected), then WhatsApp them.';
  if (!r.assignmentSentAt) return 'Wait. The email goes out an hour after they applied.';
  const hours = (Date.now() - new Date(r.assignmentSentAt).getTime()) / 3600000;
  return hours >= 24 ? 'No video after a day. Send the WhatsApp reminder (green button).' : 'Waiting for their video. If they have not sent it by tomorrow, send the WhatsApp reminder.';
}

function ago(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

function downloadCsv(rows: VisitorRow[]) {
  const head = ['First seen', 'Last seen', 'Opens', 'Stage', 'Source', 'Referrer', 'Campaign', 'Device', 'Time zone', 'Language', 'Name', 'Email', 'Phone', 'City', 'Rough location', 'Google-verified', 'LinkedIn', 'Prior internship', 'English', 'Hindi', 'Telugu', 'Early score'];
  const q = (x: unknown) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const body = rows.map((v) => [v.firstSeen, v.lastSeen, v.opens, STAGE[v.stage], v.source, v.referrer, v.campaign, v.device, v.tz, v.lang, v.name, v.email, v.phone, v.city, v.geo, v.googleVerified ? 'Yes' : '', v.linkedin,
    v.priorExperience === null ? '' : v.priorExperience ? 'Yes' : 'No', v.english, v.hindi, v.telugu === null ? '' : v.telugu ? 'Yes' : 'No', v.earlyScore].map(q).join(','));
  const blob = new Blob(['﻿' + [head.map(q).join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `khelo-careers-visitors-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function Visitors() {
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['admin', 'careers', 'visitors'], queryFn: getVisitors, staleTime: 20_000, refetchInterval: 60_000 });
  const [only, setOnly] = useState<'all' | 'known'>('all');
  if (isLoading) return <PageSpinner label="Loading visitors" />;
  if (isError || !data) return <ErrorState title="Couldn't load visitors" message={(error as Error)?.message || 'Failed to fetch.'} onRetry={() => refetch()} />;
  const bySource = data.items.reduce<Record<string, number>>((m, v) => ({ ...m, [v.source]: (m[v.source] ?? 0) + 1 }), {});
  const rows = data.items.filter((v) => only === 'all' || v.name || v.email || v.phone);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-text-secondary">
        {data.total} people opened a role. A visitor only has a name, email or phone if they typed it into the form; everyone else is a browser we can describe but not name.
      </p>
      <div className="flex flex-wrap gap-2">
        {Object.entries(bySource).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
          <span key={k} className="rounded-full border border-border px-3 py-1 text-caption font-semibold text-text-secondary">{k}: {n}</span>
        ))}
        <button onClick={() => downloadCsv(data.items)} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-caption font-semibold text-text-primary">
          <Download className="h-4 w-4" aria-hidden /> Download all (CSV)
        </button>
        <button onClick={() => setOnly(only === 'all' ? 'known' : 'all')} className="rounded-full border border-primary bg-primary/10 px-3 py-1 text-caption font-semibold text-primary">
          {only === 'all' ? 'Show only people who gave details' : 'Show everyone'}
        </button>
      </div>
      {rows.length === 0 ? <EmptyState title="Nobody yet" description="No visitors in this view." /> : (
        <ul className="flex flex-col gap-2">
          {rows.map((v) => (
            <li key={v.id}>
              <Card><CardContent className="flex flex-col gap-1.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-text-primary">{v.name || (v.email ? v.email : 'Unknown visitor')}
                    {v.googleVerified && <span className="rounded-full bg-success/15 px-2.5 py-1 text-caption font-bold text-success">Google-verified email</span>}
                    {v.earlyScore !== null && <span className="rounded-full bg-primary/10 px-2.5 py-1 text-caption font-bold text-primary">Early score {v.earlyScore}/100</span>}
                  </p>
                  <span className={`rounded-full px-2.5 py-1 text-caption font-bold ${v.stage === 'applied' ? 'bg-success/15 text-success' : v.stage === 'left' ? 'bg-warning/15 text-text-primary' : 'bg-surface text-text-secondary'}`}>{STAGE[v.stage]}</span>
                </div>
                <p className="text-caption text-text-secondary">
                  From {v.source}{v.referrer ? ` (${v.referrer})` : ''}{v.campaign ? ` · campaign ${v.campaign}` : ''} · {v.device === 'mobile' ? 'phone' : v.device === 'desktop' ? 'computer' : 'device unknown'}
                  {v.tz ? ` · ${v.tz}` : ''}{v.lang ? ` · ${v.lang}` : ''}
                </p>
                <p className="text-caption text-text-secondary">
                  Opened {v.opens} time{v.opens === 1 ? '' : 's'} · first {ago(v.firstSeen)} · last {ago(v.lastSeen)}
                  {v.filled.length ? ` · filled: ${v.filled.join(', ')}` : ''}
                </p>
                {(v.city || v.geo || v.english || v.priorExperience !== null) && (
                  <p className="text-caption text-text-secondary">
                    {v.city ? `${v.city} (typed) · ` : ''}{v.geo ? `${v.geo} (rough, from connection) · ` : ''}{v.english ? `English ${v.english}, Hindi ${v.hindi}${v.telugu ? ', Telugu' : ''} · ` : ''}
                    {v.priorExperience === null ? '' : v.priorExperience ? 'Has done a similar internship' : 'No similar internship before'}
                  </p>
                )}
                {(v.phone || v.email || v.linkedin) && (
                  <div className="flex flex-wrap gap-2 pt-1 text-body">
                    {v.phone && <a href={`tel:${v.phone}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 font-semibold"><Phone className="h-4 w-4" aria-hidden /> {v.phone}</a>}
                    {v.phone && <a href={`https://wa.me/${v.phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 font-semibold"><MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp</a>}
                    {v.linkedin && <a href={v.linkedin} onClick={(e) => openLinkedIn(v.linkedin!, e)} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 font-semibold"><ExternalLink className="h-4 w-4" aria-hidden /> LinkedIn</a>}
                    {v.email && <a href={`mailto:${v.email}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 font-semibold"><Mail className="h-4 w-4" aria-hidden /> {v.email}</a>}
                  </div>
                )}
              </CardContent></Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const LEVEL = { native: 'Native', fluent: 'Fluent', basic: 'Basic' } as const;

function Application({ r }: { r: ApplicationRow }) {
  const qc = useQueryClient();
  const [note, setNote] = useState(r.adminNote ?? '');
  const [opening, setOpening] = useState(false);
  const [showLetter, setShowLetter] = useState(false);
  const letter = useQuery({ queryKey: ['admin', 'careers', 'letter', r.id], queryFn: () => getLetter(r.id), enabled: showLetter });
  const save = useMutation({
    mutationFn: (body: { status?: ApplicationStatus; adminNote?: string; videoReview?: Partial<Record<VideoKey, number>>; whatsappSent?: boolean }) => updateApplication(r.id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'careers'] }),
  });
  const resend = useMutation({
    mutationFn: () => resendAssignment(r.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'careers'] }),
  });
  const phone = r.phone.replace(/\D/g, '');
  const chip = 'inline-flex h-10 items-center gap-1.5 rounded-lg border border-border px-3 font-semibold';

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-semibold text-text-primary">{r.name} {r.emailVerified && <span className="rounded-full bg-success/15 px-2.5 py-1 text-caption font-bold text-success">Google-verified email</span>} <FitBadge score={r.fitScore} label={r.fitLabel} /> {r.videoScore !== null && <span className="inline-flex items-center rounded-full bg-success/15 px-2.5 py-1 text-caption font-bold text-success">Video {r.videoScore}/25</span>} {r.videoUrl && r.videoScore === null && <span className="inline-flex items-center rounded-full bg-warning/15 px-2.5 py-1 text-caption font-bold text-text-primary">Video to watch</span>} {r.whatsappAt && <span className="inline-flex items-center rounded-full bg-success/15 px-2.5 py-1 text-caption font-bold text-success">WhatsApp sent {ago(r.whatsappAt)}</span>}</p>
            <p className="text-caption text-text-secondary">
              {r.roleTitle} · {r.city}{r.geo ? ` (connection: ${r.geo})` : ''} · {new Date(r.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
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
          English: {LEVEL[r.englishLevel]} · Hindi: {LEVEL[r.hindiLevel]} · Telugu: {r.knowsTelugu ? 'Yes' : 'No'}{r.priorExperience === null ? '' : ` · Similar internship before: ${r.priorExperience ? 'Yes' : 'No'}`}
        </p>
        {r.fitNotes.length > 0 && (
          <ul className="list-disc pl-5 text-caption text-text-secondary">
            {r.fitNotes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        )}
        <p className="whitespace-pre-wrap text-body text-text-secondary">{r.why}</p>

        <div className="flex flex-wrap gap-2 text-body">
          <button type="button" disabled={opening} onClick={async () => { setOpening(true); try { await openResume(r.id); } finally { setOpening(false); } }} className={`${chip} bg-primary text-white border-primary`}>
            <FileText className="h-4 w-4" aria-hidden /> {opening ? 'Opening...' : 'View résumé (PDF)'}
          </button>
          <a href={`tel:${r.phone}`} className={chip}><Phone className="h-4 w-4" aria-hidden /> {r.phone}</a>
          <a href={`https://wa.me/${phone}?text=${encodeURIComponent(`Hi ${r.name.split(' ')[0]}, it’s KHEL-O. Thanks for applying for ${r.roleTitle}. `)}`} target="_blank" rel="noopener noreferrer" onClick={() => save.mutate({ whatsappSent: true })} className={chip}>
            <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
          </a>
          <a href={`mailto:${r.email}`} className={chip}><Mail className="h-4 w-4" aria-hidden /> {r.email}</a>
          {r.linkedinUrl && (
            <a href={r.linkedinUrl} onClick={(e) => openLinkedIn(r.linkedinUrl!, e)} target="_blank" rel="noopener noreferrer" className={chip}><ExternalLink className="h-4 w-4" aria-hidden /> LinkedIn</a>
          )}
        </div>

        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="flex flex-wrap items-center gap-2 text-caption font-bold text-text-primary">
            Video step:
            {r.videoUrl
              ? <span className="text-success">received {r.videoAt ? ago(r.videoAt) : ''}</span>
              : r.assignmentSentAt ? <span className="text-text-secondary">letter sent {ago(r.assignmentSentAt)}, waiting for the link</span> : <span className="text-warning">letter goes out about {new Date(new Date(r.createdAt).getTime() + 3600000).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} (1 hour after they applied)</span>}
            <button type="button" disabled={resend.isPending} onClick={() => resend.mutate()} className="h-8 rounded-lg border border-border px-3 font-semibold disabled:opacity-50">
              {resend.isPending ? 'Sending…' : r.assignmentSentAt ? 'Send the letter again' : 'Send the letter'}
            </button>
          </p>
          <p className="mt-2 rounded-lg bg-primary/10 px-3 py-2 text-caption font-semibold text-text-primary">
            Next: {nextStep(r)}
          </p>
          <button type="button" onClick={() => setShowLetter((v) => !v)} className="mt-2 text-caption font-semibold text-primary underline">
            {showLetter ? 'Hide the email they get' : 'See the email they get (and their video link)'}
          </button>
          {showLetter && (
            <div className="mt-2 rounded-lg border border-border bg-card p-3 text-caption text-text-secondary">
              {letter.isLoading && 'Loading…'}
              {letter.data && (
                <>
                  <p className="font-bold text-text-primary">To: {letter.data.to}</p>
                  <p className="font-bold text-text-primary">Subject: {letter.data.subject}</p>
                  <p className="mt-2 whitespace-pre-wrap break-words">{letter.data.text}</p>
                  <p className="mt-2 text-text-secondary">Replies to this email go to founder@khel-o.com and uzair042005@gmail.com. They are not shown in this app.</p>
                </>
              )}
            </div>
          )}
          {!r.assignmentSentAt && !r.videoUrl && (
            <p className="mt-2 text-caption text-text-secondary">The WhatsApp button appears here once the email has gone out.</p>
          )}
          {(r.assignmentSentAt || r.videoUrl) && <a
            href={`https://wa.me/${phone}?text=${encodeURIComponent(r.videoUrl
              ? `Hi ${r.name.split(' ')[0]}, it’s KHEL-O. Thank you for the video, we are watching it and will message you soon.`
              : `Hi ${r.name.split(' ')[0]}, it’s KHEL-O. Thanks for applying for ${r.roleTitle}. We have emailed you the next step (a short video task). Please check your email from abdullah@khel-o.com, also in Promotions or Spam, and follow the steps. Reply here if you need any help.`)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => save.mutate({ whatsappSent: true })}
            className={`${chip} mt-2 ${r.whatsappAt ? 'bg-warning/10 text-text-primary border-warning/50' : 'bg-success/10 text-success border-success/40'}`}
          >
            <MessageCircle className="h-4 w-4" aria-hidden /> {r.whatsappAt ? `Already messaged ${ago(r.whatsappAt)}. Send again` : r.videoUrl ? 'WhatsApp: video received' : 'WhatsApp: ask them to check email'}
          </a>}
          <a
            href={`https://wa.me/${phone}?text=${encodeURIComponent(`Hi ${r.name.split(' ')[0]}, it’s Abdullah from KHEL-O. If you have any doubt about KHEL-O, how it works or the internship, ask me anything here and I will reply as soon as I can.`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={`${chip} mt-2 ml-2`}
          >
            <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp: ask me anything
          </a>
          {r.whatsappAt && <p className="mt-1 text-caption font-semibold text-text-primary">You already sent them a WhatsApp {ago(r.whatsappAt)}. Only send again if they have not replied.</p>}
          {r.videoUrl && (
            <>
              <a href={r.videoUrl} target="_blank" rel="noopener noreferrer" className={`${chip} mt-2 bg-primary text-white border-primary`}><ExternalLink className="h-4 w-4" aria-hidden /> Watch the video</a>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {VIDEO_ITEMS.map((it) => (
                  <label key={it.key} className="flex items-center justify-between gap-2 text-caption text-text-secondary">
                    {it.label}
                    <select
                      aria-label={`${it.label} for ${r.name}`}
                      value={r.videoReview?.[it.key] ?? ''}
                      onChange={(e) => save.mutate({ videoReview: { ...(r.videoReview ?? {}), [it.key]: Number(e.target.value) } })}
                      className="h-9 rounded-lg border border-border bg-card px-2 text-body"
                    >
                      <option value="" disabled>Score</option>
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              {r.videoScore !== null && <p className="mt-2 text-caption font-bold text-text-primary">Video score: {r.videoScore} / 25</p>}
            </>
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

type Stage = 'watch' | 'waiting' | 'scored' | 'rejected' | 'all';

/** Where an application is in the hiring steps, in the order the founders work through them. */
function stageOf(r: ApplicationRow): Exclude<Stage, 'all'> {
  if (r.status === 'rejected') return 'rejected';
  if (r.videoUrl) return r.videoScore === null ? 'watch' : 'scored';
  return 'waiting';
}

const STAGE_INFO: Record<Stage, { label: string; hint: string }> = {
  watch: { label: 'Videos to watch', hint: 'These people sent their video. Watch it, then give the five scores. Oldest first.' },
  waiting: { label: 'Waiting for video', hint: 'They applied. The email goes out an hour after they apply; once it has, a green WhatsApp button appears to remind them to check it. Best résumé fit first.' },
  scored: { label: 'Scored', hint: 'You have scored their video. Best video score first. Change the status to Shortlisted or Interview for the ones you want to talk to.' },
  rejected: { label: 'Rejected', hint: 'Marked as rejected.' },
  all: { label: 'Everyone', hint: 'Every application, best résumé fit first.' },
};

export default function AdminCareersPage() {
  const [tab, setTab] = useState<'applications' | 'visitors'>('applications');
  const [pick, setPick] = useState<Stage | null>(null);
  const [sort, setSort] = useState<'smart' | 'newest' | 'oldest' | 'best'>('smart');
  const [notMessaged, setNotMessaged] = useState(false);
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['admin', 'careers'], queryFn: getApplications, staleTime: 30_000 });

  if (isLoading) return <PageSpinner label="Loading applications" />;
  if (isError || !data) return <ErrorState title="Couldn't load applications" message={(error as Error)?.message || 'Failed to fetch.'} onRetry={() => refetch()} />;

  const n = (st: Stage) => (st === 'all' ? data.items.length : data.items.filter((r) => stageOf(r) === st).length);
  // Opens on the first step that has someone in it, so the page always starts with what needs you.
  const stage: Stage = pick ?? (n('watch') ? 'watch' : n('waiting') ? 'waiting' : n('scored') ? 'scored' : 'all');
  const fit = (r: ApplicationRow) => r.fitScore ?? -1;
  const inStage = data.items.filter((r) => stage === 'all' || stageOf(r) === stage);
  const unmessaged = inStage.filter((r) => !r.whatsappAt).length;
  const best = (r: ApplicationRow) => (r.videoScore ?? -1) * 1000 + fit(r); // videos first, then résumé fit
  const rows = inStage
    .filter((r) => !notMessaged || !r.whatsappAt)
    .sort((a, b) =>
      sort === 'newest' ? b.createdAt.localeCompare(a.createdAt)
      : sort === 'oldest' ? a.createdAt.localeCompare(b.createdAt)
      : sort === 'best' ? best(b) - best(a)
      : stage === 'watch' ? (a.videoAt ?? '').localeCompare(b.videoAt ?? '')
      : stage === 'scored' ? (b.videoScore ?? 0) - (a.videoScore ?? 0) || fit(b) - fit(a)
      : fit(b) - fit(a));

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div>
        <h1 className="font-heading text-h2 text-text-primary lg:text-h1">Careers</h1>
        <p className="mt-0.5 text-body text-text-secondary">
          {data.total} {data.total === 1 ? 'person has' : 'people have'} applied. Visitors shows everyone who opened the link, even if they did not apply.
          {n('watch') > 0 ? ` ${n('watch')} ${n('watch') === 1 ? 'video is' : 'videos are'} waiting for you to watch.` : ' No videos waiting for you right now.'}
        </p>
      </div>
      <div className="flex gap-2">
        {([['applications', `Applicants (${data.total})`], ['visitors', 'Visitors']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`h-10 whitespace-nowrap rounded-lg border px-4 font-semibold ${tab === k ? 'border-primary bg-primary text-white' : 'border-border text-text-secondary'}`}>{l}</button>
        ))}
      </div>
      {tab === 'visitors' ? <Visitors /> : (<>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(['watch', 'waiting', 'scored', 'all'] as const).map((st, i) => (
          <button
            key={st}
            onClick={() => setPick(st)}
            aria-pressed={stage === st}
            className={`rounded-xl border p-3 text-left transition-colors ${stage === st ? 'border-primary bg-primary/10' : 'border-border bg-card hover:bg-surface'}`}
          >
            <span className="block text-caption font-semibold text-text-secondary">{st === 'all' ? 'All' : `Step ${i + 1}`}</span>
            <span className="block font-heading text-h2 font-bold text-text-primary">{n(st)}</span>
            <span className="block text-caption font-semibold text-text-primary">{STAGE_INFO[st].label}</span>
          </button>
        ))}
      </div>
      <p className="-mt-3 text-caption text-text-secondary">
        {STAGE_INFO[stage].hint}
        {n('rejected') > 0 && stage !== 'rejected' && <> <button onClick={() => setPick('rejected')} className="font-semibold text-primary underline">Rejected ({n('rejected')})</button></>}
      </p>
      <div className="-mt-2 flex flex-wrap items-center gap-2 text-body">
        <label className="flex items-center gap-2 font-semibold text-text-primary">
          Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-10 rounded-lg border border-border bg-card px-3 font-semibold">
            <option value="smart">Best for this step</option>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="best">Best score first</option>
          </select>
        </label>
        <button
          type="button"
          onClick={() => setNotMessaged((v) => !v)}
          aria-pressed={notMessaged}
          className={`h-10 rounded-lg border px-3 font-semibold ${notMessaged ? 'border-primary bg-primary text-white' : 'border-border text-text-secondary'}`}
        >
          Not messaged on WhatsApp yet ({unmessaged})
        </button>
      </div>
      {rows.length === 0 ? (
        <EmptyState title="Nothing here" description={stage === 'watch' ? 'No new videos to watch. They will show up here, and you get a bell alert.' : 'No applications in this step.'} />
      ) : (
        <ul className="flex flex-col gap-3">{rows.map((r) => <li key={r.id}><Application r={r} /></li>)}</ul>
      )}
      </>)}
    </div>
  );
}
