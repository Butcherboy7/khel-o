'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, FileText } from 'lucide-react';
import { getVideoPage, submitVideo } from '@/lib/api/careers';

type Who = { name: string; role: string; submitted: boolean; url: string | null };

const ASKS = [
  'What is KHEL-O?',
  'Why do gaming cafés need it?',
  'A café owner says "I am busy, why should I care?" What do you tell them?',
];

/** The page behind the link in the applicant's email. The link itself is the login: it is signed and personal. */
export function VideoForm({ token }: { token: string }) {
  const [who, setWho] = useState<Who | null>(null);
  const [bad, setBad] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    getVideoPage(token).then((w) => { setWho(w); if (w.url) setUrl(w.url); }).catch(() => setBad(true));
  }, [token]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await submitVideo(token, url);
      setDone(true);
    } catch (err) {
      setError((err as Error)?.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (bad) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6">
        <h1 className="font-heading text-h2 font-bold text-text-primary">This link is not valid</h1>
        <p className="mt-2 text-body text-text-secondary">Please open the link from the email we sent you. If it still fails, reply to that email and we will help.</p>
      </div>
    );
  }
  if (!who) return <p className="text-body text-text-secondary" role="status">Loading…</p>;

  if (done) {
    return (
      <div role="status" className="rounded-2xl border border-border bg-card p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" aria-hidden />
        <p className="mt-3 font-heading text-h3 font-bold text-text-primary">Got it, thank you {who.name}</p>
        <p className="mt-1 text-body text-text-secondary">
          Two of us will watch your video. If we like it, we will message you on WhatsApp or email for the next step. You can paste a new link here any time if you filmed it again.
        </p>
        <button type="button" onClick={() => setDone(false)} className="mt-4 min-h-[44px] text-body font-semibold text-primary underline">Change my link</button>
      </div>
    );
  }

  return (
    <>
      <header>
        <p className="text-overline font-bold uppercase tracking-wider text-primary">{who.role}</p>
        <h1 className="mt-2 font-heading text-h1 font-bold tracking-tight text-text-primary">Hi {who.name}, send us your video</h1>
        <p className="mt-2 text-body text-text-secondary">Film it on your phone, upload it to Google Drive, and paste the link below.</p>
      </header>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="font-heading text-h4 font-bold text-text-primary">What to say, in 60 to 90 seconds</h2>
        <ol className="mt-3 flex flex-col gap-2">
          {ASKS.map((t, i) => (
            <li key={t} className="flex gap-3 text-body text-text-secondary">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-caption font-bold text-primary">{i + 1}</span>
              <span>{t}</span>
            </li>
          ))}
        </ol>
        <ul className="mt-4 list-disc pl-5 text-body text-text-secondary">
          <li>One take, no script, no slides, no editing.</li>
          <li>Hindi or English, whichever you speak best.</li>
          <li>Open khel-o.com first, look at a café page, and mention one thing you saw.</li>
        </ul>
        <a href="/careers/KHELO-intern-guide.pdf" target="_blank" rel="noopener" className="mt-4 inline-flex min-h-[44px] items-center gap-2 text-body font-semibold text-primary underline">
          <FileText className="h-5 w-5" aria-hidden /> Open the intern guide (PDF)
        </a>
      </section>

      <form onSubmit={send} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
        <label htmlFor="video-url" className="text-h4 font-semibold text-text-primary">Link to your video</label>
        <input
          id="video-url"
          name="video-url"
          type="url"
          inputMode="url"
          autoComplete="off"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://drive.google.com/file/d/…"
          className="min-h-[48px] rounded-xl border border-border bg-surface px-4 text-body text-text-primary"
        />
        <p className="text-caption text-text-secondary">
          In Google Drive: tap the three dots on your video, choose Share, then change &ldquo;Restricted&rdquo; to &ldquo;Anyone with the link&rdquo;. We cannot watch it if it is private.
        </p>
        {error && <p role="alert" className="text-body font-semibold text-error">{error}</p>}
        <button type="submit" disabled={busy} className="min-h-[48px] rounded-xl bg-primary px-5 text-body font-bold text-white disabled:opacity-60">
          {busy ? 'Sending…' : who.submitted ? 'Send new link' : 'Send my video'}
        </button>
      </form>
    </>
  );
}
