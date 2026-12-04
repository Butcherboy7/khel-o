import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getBracket, type Bracket } from '@/lib/api/challenges';
import { challengeDay } from '@/lib/challenge';
import { WinClient } from './WinClient';

interface PageProps {
  params: Promise<{ slug: string; place: string }>;
}

// The name must show the moment the final is entered, so never cache this page.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Congratulations', robots: { index: false, follow: false } };

const LOOK = {
  1: { tag: 'CHAMPIONS', line: 'You took the whole thing.', main: '#F5C84A', soft: '#7A5F12', label: '1st' },
  2: { tag: 'RUNNERS-UP', line: 'One game away. That is a serious run.', main: '#D5DAE3', soft: '#5A6070', label: '2nd' },
} as const;

/** The page behind the QR on the envelope: the team's name, sprayed big. /win/1 = champions, /win/2 = runners-up. */
export default async function WinPage({ params }: PageProps) {
  const { slug, place } = await params;
  if (place !== '1' && place !== '2') notFound();
  const n = Number(place) as 1 | 2;
  const look = LOOK[n];

  let b: Bracket | null = null;
  try {
    b = await getBracket(slug);
  } catch {
    b = null;
  }
  if (!b) notFound();
  const team = b.standings.find((s) => s.place === n);
  const ch = b.challenge;
  const shareText = team ? `${team.name}: ${look.tag.toLowerCase()} of the Valorant 5v5 at XQZ. #KHELO` : '';

  return (
    <div
      className="relative min-h-screen overflow-hidden bg-[#07080D] text-[#F4F1EA]"
      style={{ ['--m' as string]: look.main, ['--s' as string]: look.soft }}
    >
      <style>{`
        @keyframes fall{0%{transform:translateY(-12vh) rotate(0)}100%{transform:translateY(112vh) rotate(540deg)}}
        @keyframes pop{0%{transform:scale(.6) rotate(-6deg);opacity:0}60%{transform:scale(1.08) rotate(-3deg);opacity:1}100%{transform:scale(1) rotate(-3deg)}}
        .cf{position:absolute;top:0;width:10px;height:18px;animation:fall linear infinite;opacity:.9}
        .pop{animation:pop .7s cubic-bezier(.2,1.4,.4,1) both}
        @media (prefers-reduced-motion:reduce){.cf{display:none}.pop{animation:none;transform:rotate(-3deg)}}
      `}</style>

      {team &&
        Array.from({ length: 26 }).map((_, i) => (
          <i
            key={i}
            className="cf"
            style={{
              left: `${(i * 37) % 100}%`,
              background: ['var(--m)', '#FF4655', '#F4F1EA'][i % 3],
              animationDuration: `${4 + (i % 5)}s`,
              animationDelay: `${(i % 7) * -0.9}s`,
            }}
          />
        ))}

      <main className="relative mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 py-12 text-center">
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.28em] text-[#FF4655]">
          KHEL-O × XQZ · Valorant 5v5
        </p>

        {team ? (
          <>
            <p className="pop mt-8 font-heading text-[64px] font-bold uppercase italic leading-[0.9] text-[color:var(--m)]" style={{ textShadow: '4px 4px 0 var(--s)' }}>
              {look.tag}
            </p>
            <h1 className="mt-6 break-words font-heading text-[56px] font-bold uppercase leading-[0.95]" style={{ textShadow: '3px 3px 0 #FF4655' }}>
              {team.name}
            </h1>
            <p className="mt-6 text-lg text-[#DADCE3]">Congratulations. {look.line}</p>
            <p className="mt-2 text-sm text-[#A3A6B1]">
              {look.label} place at XQZ Gaming Cafe, {challengeDay(ch.startsAt)}.
            </p>
            <WinClient ready text={shareText} />
            <p className="mt-10 text-xs text-[#6F7380]">Screenshot this and tag us. See you at the next one.</p>
          </>
        ) : (
          <>
            <p className="mt-8 font-heading text-5xl font-bold uppercase leading-none">Almost there.</p>
            <p className="mt-4 text-[#A3A6B1]">The final result is not in yet. This page updates by itself, keep it open.</p>
            <WinClient ready={false} text="" />
          </>
        )}
      </main>
    </div>
  );
}
