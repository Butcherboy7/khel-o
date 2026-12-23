'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getMyApplication, type MyApplication } from '@/lib/api/ownerForm';
import { useAuthStore } from '@/store/authStore';

const KEY = 'khelo_owner_applied';
/** Set when someone sends their café form on this phone, so Home only asks the server for people who applied. */
export function rememberOwnerApplied() { try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked */ } }

/** "Your café still needs": the exact things KHEL-O asked for, until the owner sends them. */
export function OwnerFixStrip({ always = false }: { always?: boolean }) {
  const { user } = useAuthStore();
  const [mine, setMine] = useState<MyApplication | null>(null);
  useEffect(() => {
    if (!user) return;
    if (!always) { try { if (!localStorage.getItem(KEY)) return; } catch { return; } }
    let live = true;
    getMyApplication().then((m) => { if (live) setMine(m); }).catch(() => {});
    return () => { live = false; };
  }, [user, always]);
  if (!mine?.fixes?.length || !mine.url) return null;
  return (
    <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4" aria-labelledby="owner-fix-title" data-testid="owner-fix-strip">
      <h2 id="owner-fix-title" className="font-heading text-h3 text-text-primary">{mine.cafeName} still needs</h2>
      <ul className="mt-1 list-disc pl-5 text-body text-text-primary">{mine.fixes.map((f) => <li key={f}>{f.replace(/^Please add: /, '')}</li>)}</ul>
      <Link href={mine.url} className="mt-3 inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-body font-semibold text-white">Do it now</Link>
    </section>
  );
}
