'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

/** Re-checks the result every 20s until it is in; offers a share button once it is. */
export function WinClient({ ready, text }: { ready: boolean; text: string }) {
  const router = useRouter();
  const [note, setNote] = useState('');

  useEffect(() => {
    if (ready) return;
    const t = setInterval(() => router.refresh(), 20000);
    return () => clearInterval(t);
  }, [ready, router]);

  if (!ready) return null;

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'KHEL-O', text, url });
      } else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setNote('Link copied. Post it!');
      }
    } catch {
      /* dismissed */
    }
  }

  return (
    <div className="mt-8">
      <button
        type="button"
        onClick={share}
        className="rounded-xl bg-[#F4F1EA] px-6 py-4 font-heading text-lg font-bold uppercase tracking-wider text-[#07080D] shadow-[4px_4px_0_#FF4655] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_#FF4655]"
      >
        Share this
      </button>
      {note && <p className="mt-3 text-sm text-[#A3A6B1]">{note}</p>}
    </div>
  );
}
