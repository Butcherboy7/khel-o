'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getIndexing } from '@/lib/api/acquisition';
import { Skeleton, btnSoft } from '@/components/acquisition/bits';
import { cn } from '@/lib/cn';

const KEY = 'khelo-indexed-urls';

/** Links to paste into Google Search Console. Copying a link marks it as submitted (kept in this browser). */
export default function IndexingPage() {
  const q = useQuery({ queryKey: ['acq', 'indexing'], queryFn: getIndexing });
  const [done, setDone] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  useEffect(() => { try { setDone(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* private mode */ } }, []);
  const save = (d: Record<string, string>) => { setDone(d); try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* ignore */ } };
  const items = q.data?.items ?? [];
  const todo = items.filter((i) => !done[i.url]);
  const copy = async (urls: string[]) => {
    try { await navigator.clipboard.writeText(urls.join('\n')); } catch { setMsg('Could not copy. Select the link and copy it.'); return; }
    const now = new Date().toISOString().slice(0, 10);
    save({ ...done, ...Object.fromEntries(urls.map((u) => [u, now])) });
    setMsg(urls.length === 1 ? 'Copied. Marked as submitted.' : `Copied ${urls.length} links. Marked as submitted.`);
  };
  if (!q.data) return <div className="space-y-4 p-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-h1">Google indexing</h1>
        <button className={cn(btnSoft, 'font-semibold')} onClick={() => copy(todo.slice(0, 10).map((i) => i.url))} disabled={!todo.length}>Copy the next 10</button>
      </div>
      <p className="text-caption text-text-secondary">Paste each link into Google Search Console, then URL inspection, then Request indexing. Google allows about 10 a day. Copying a link marks it as submitted on this browser. {done && `${Object.keys(done).length} submitted so far, ${todo.length} to go.`}</p>
      {msg && <p className="rounded-lg bg-surface px-3 py-2 text-caption" role="status">{msg}</p>}
      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {items.map((i) => (
          <li key={i.url} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1"><p className="truncate text-body font-semibold">{i.title}</p><p className="truncate text-caption text-text-secondary">{i.type} · {i.url}</p></div>
            {done[i.url] ? <span className="text-caption text-success">Submitted {done[i.url]}</span> : null}
            <button className={btnSoft} onClick={() => copy([i.url])}>Copy</button>
            {done[i.url] && <button className="text-caption text-text-secondary underline" onClick={() => { const n = { ...done }; delete n[i.url]; save(n); }}>Undo</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
