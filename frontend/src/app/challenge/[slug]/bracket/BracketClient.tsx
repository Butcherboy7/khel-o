'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { teamChallengeConfig } from '@/challenges';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, Swords, Trophy } from 'lucide-react';
import { getBracket, type Bracket, type BracketMatch } from '@/lib/api/challenges';
import { BracketView, Podium } from '@/components/challenge/BracketView';
import { Celebration } from '@/components/challenge/Celebration';
import { ShareCardButton } from '@/components/challenge/ShareCardButton';
import { Roster, TeamBracket, UpNextStrip } from '@/components/challenge/team/TeamBracket';

/** Refreshes on its own every few seconds, so the projector and phones
 *  follow the results as the referee enters them. */
function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px) and (min-height: 600px)');
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

const PHOTOS_URL = 'https://photos.app.goo.gl/JY8Eca1Btg2M2eZf6';

/** Projector after the final: the champions and runners-up, and where to find the day's photos. */
function EventPhotos() {
  return (
    <div className="flex h-full min-h-0 items-stretch gap-[1.5vw]">
      <figure className="flex min-h-0 min-w-0 flex-[1.7] flex-col gap-[1vh]">
        <div className="min-h-0 flex-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/challenges/valorant-5v5-xqz/champions.jpg" alt="NHK, the champions" className="h-full w-full rounded-2xl object-contain" />
        </div>
        <figcaption className="text-center text-[min(1.8vw,3vh)] font-bold uppercase tracking-[0.18em] text-[#E8675D]">Champions · NHK</figcaption>
      </figure>
      <figure className="flex min-h-0 min-w-0 flex-1 flex-col gap-[1vh]">
        <div className="min-h-0 flex-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/challenges/valorant-5v5-xqz/runners-up.jpg" alt="Code Esports, the runners-up" className="h-full w-full rounded-2xl object-contain" />
        </div>
        <figcaption className="text-center text-[min(1.8vw,3vh)] font-bold uppercase tracking-[0.18em] text-white/70">Runners-up · Code Esports</figcaption>
      </figure>
      <a href={PHOTOS_URL} target="_blank" rel="noopener noreferrer" className="flex min-h-0 flex-[0.8] flex-col items-center justify-center gap-[1.2vh] rounded-2xl border border-white/10 bg-white/5 p-[1.2vw] text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/challenges/valorant-5v5-xqz/photos-qr.png" alt="QR code for the event photos" className="aspect-square min-h-0 w-full max-w-[22vw] flex-1 rounded-xl bg-white object-contain p-[0.6vw]" />
        <p className="text-[min(1.6vw,2.8vh)] font-bold uppercase tracking-[0.14em] text-[#F4F1EC]">Today&apos;s photos</p>
        <p className="break-all text-[min(1.1vw,1.9vh)] text-white/60">{PHOTOS_URL.replace('https://', '')}</p>
      </a>
    </div>
  );
}

/** "Wednesday, 30 Dec at 7 PM" in IST. */
function drawWhen(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).replace(':00', '').toUpperCase();
  return `${day} at ${time}`;
}

export function BracketClient({ slug, projector }: { slug: string; projector: boolean }) {
  const wide = useWide();
  const { data, error } = useQuery({
    queryKey: ['challenge', slug, 'bracket'],
    queryFn: () => getBracket(slug),
    refetchInterval: (q) => (q.state.data?.challenge.status === 'finished' ? 60_000 : 5_000),
  });

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0E0F13] text-[#A3A6B1]">
        {error ? 'No bracket here.' : 'Loading the bracket…'}
      </div>
    );
  }

  const ch = data.challenge;
  const finished = ch.status === 'finished';
  // The bracket data has no team flag; the challenge's own config says it's a team challenge.
  const cfg = teamChallengeConfig(slug);
  const isTeam = Boolean((ch as typeof ch & { team?: unknown }).team) || !!cfg;

  if (projector && isTeam) {
    return (
      <div className="fixed inset-0 z-[200] flex flex-col gap-[1.5vh] bg-[#0A0809] px-[2.5vw] py-[2.5vh] text-[#F4F1EC]">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[min(1.6vw,2.6vh)] font-bold uppercase tracking-[0.2em] text-[#E8675D]">{ch.title}</p>
          <Link href={`/challenge/${slug}/bracket`} className="shrink-0 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-white/50 hover:text-white">
            Exit projector
          </Link>
        </div>
        {!data.drawn ? (
          <p className="mt-[20vh] text-center font-heading text-[min(4vw,7vh)] font-bold">The bracket is coming up</p>
        ) : (
          <>
            {finished && data.standings.length > 0 && <Celebration id={`projector-${slug}`} big={wide} />}
            {!finished && <UpNextStrip b={data} big />}
            {data.standings.length > 0 && (finished || !data.upNext) && <Podium bracket={data} big={wide} team />}
            <div className="min-h-0 flex-1">
              {finished && slug === 'valorant-5v5-xqz' ? <EventPhotos /> : <TeamBracket b={data} mode="projector" />}
            </div>
          </>
        )}
      </div>
    );
  }

  if (projector) {
    // The big-screen sizes (vw/vh) only make sense on a real screen. On a phone
    // or tablet the page scrolls and pinch-zooms like any other.
    return (
      <div
        className={`fixed inset-0 z-[200] flex flex-col overscroll-contain bg-black text-white [touch-action:pan-x_pan-y_pinch-zoom] ${
          wide ? 'overflow-hidden px-[4vw] py-[4vh]' : 'overflow-auto px-4 py-4'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <p className={`font-bold uppercase tracking-[0.2em] text-[#E8675D] ${wide ? 'text-[min(1.8vw,2.8vh)]' : 'text-xs'}`}>{ch.title}</p>
          {/* Quiet on the big screen, there when the host needs to leave. */}
          <Link href={`/challenge/${slug}/bracket`} className="shrink-0 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-white/40 hover:text-white focus-visible:text-white">
            Exit projector
          </Link>
        </div>
        {!data.drawn ? (
          <p className="mt-[20vh] text-center font-heading text-[min(4vw,7vh)] font-bold">The bracket is coming up</p>
        ) : (
          <>
            {data.ready.length > 0 && !finished && <UpNext matches={data.ready} big={wide} />}
            {finished && data.standings.length > 0 && <Celebration id={`projector-${slug}`} big={wide} />}
            {data.standings.length > 0 && (finished || !data.upNext) && (
              <div className="mt-[2vh]">
                <Podium bracket={data} big={wide} team={isTeam} />
              </div>
            )}
            <div className={wide ? 'mt-[3vh] flex-1' : 'mt-4 pb-10'}>
              <BracketView bracket={data} big={wide} />
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0E0F13] text-[#F4F1EC]">
      <header className={`mx-auto flex items-center gap-2 px-4 pt-4 ${isTeam ? 'max-w-7xl' : 'max-w-5xl'}`}>
        <Link href={`/challenge/${slug}`} className="-ml-2 flex min-h-[44px] items-center gap-1 rounded-full px-2 text-sm font-semibold text-[#A3A6B1] hover:text-[#F4F1EC]">
          <ChevronLeft className="h-4 w-4" /> Challenge
        </Link>
      </header>
      <main className={`mx-auto px-4 pb-16 pt-5 ${isTeam ? 'max-w-7xl' : 'max-w-5xl'}`}>
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#E8675D]">{finished ? 'Results' : 'Live bracket'}</p>
        <h1 className="mt-1 font-heading text-2xl font-bold">{ch.title}</h1>
        <p className="mt-1 text-sm text-[#A3A6B1]">
          {ch.game} at {ch.cafe.name}.{' '}
          {isTeam
            ? cfg?.edition.formatNote ?? 'One game per match. Quarterfinals: Swift Play (first to 5). Semi-finals and final: Standard Competitive (first to 13).'
            : `Best of ${ch.bestOf}${ch.finalBestOf !== ch.bestOf ? `, final best of ${ch.finalBestOf}` : ''}.`}
        </p>

        {!data.drawn ? (
          <p className="mt-10 rounded-2xl border border-dashed border-[#3A3E4A] p-6 text-center text-[#A3A6B1]">
            {isTeam
              ? `The bracket drops on ${cfg ? drawWhen(cfg.dates.bracketDraw) : 'draw day'}. It shows here as soon as it is drawn, with your match time.`
              : 'We make the matches at the café when check-in closes. You will see them here.'}
          </p>
        ) : (
          <>
            {data.standings.length > 0 && (
              <section className="mt-5">
                {finished && <Celebration id={`results-${slug}`} />}
                <Podium bracket={data} team={isTeam} />
                {finished && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {ch.championPhotoUrl && (
                      <Link
                        href={`/challenge/${slug}/champion`}
                        className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#D0463C] font-semibold text-white"
                      >
                        <Trophy className="h-4 w-4" /> Meet the champion
                      </Link>
                    )}
                    <ShareCardButton
                      src={`/challenge/${slug}/card/results`}
                      fileName={`khelo-${slug}-results.png`}
                      text={`${ch.title}: the results`}
                      label="Share the results"
                      challenge={slug}
                      kind="results"
                    />
                  </div>
                )}
              </section>
            )}
            {isTeam ? (
              <>
                {!finished && data.ready.length > 0 && <div className="mt-5"><UpNextStrip b={data} /></div>}
                <div className="mt-5"><Roster b={data} tone="dark" /></div>
                <section className="mt-6"><TeamBracket b={data} /></section>
              </>
            ) : (
              <>
                {data.ready.length > 0 && !finished && (
                  <div className="mt-5">
                    <UpNext matches={data.ready} />
                  </div>
                )}
                <section className="mt-6">
                  <BracketView bracket={data} />
                </section>
              </>
            )}
            {isTeam && <MatchTimes bracket={data} />}
          </>
        )}
      </main>
    </div>
  );
}

/** The next few matches that can start now: the café sends each one to
 *  whichever setup is free, so players watch here for their names. */
function UpNext({ matches, big = false }: { matches: BracketMatch[]; big?: boolean }) {
  const [first, ...rest] = matches.slice(0, big ? 4 : 3);
  const more = matches.length - 1 - rest.length;
  return (
    <div className={`rounded-2xl border border-[#5A2A26] bg-[#1A1114] ${big ? 'mt-[2vh] px-[2vw] py-[2vh]' : 'p-4'}`}>
      <p className={`flex items-center gap-2 font-bold uppercase tracking-[0.16em] text-[#E8675D] ${big ? 'text-[min(1.4vw,2.2vh)]' : 'text-[11px]'}`}>
        <Swords className={big ? 'h-[2.4vh] w-[2.4vh]' : 'h-3.5 w-3.5'} />{' '}
        {first.postponed ? 'Waiting for a player' : 'Up next'} · {first.name} · best of {first.bestOf}
      </p>
      <p className={`mt-1 font-heading font-bold ${big ? 'text-[min(4vw,6.5vh)]' : 'text-2xl'}`}>
        {first.a?.name} <span className="text-[#A3A6B1]">vs</span> {first.b?.name}
      </p>
      {rest.length > 0 && (
        <div className={`border-t border-[#3A2226] ${big ? 'mt-[1.5vh] pt-[1.2vh]' : 'mt-3 pt-2'}`}>
          <p className={`font-bold uppercase tracking-[0.16em] text-[#A3A6B1] ${big ? 'text-[min(1.1vw,1.8vh)]' : 'text-[10px]'}`}>
            Next, when a screen is free
          </p>
          <ul className={big ? 'mt-[0.6vh] flex flex-col gap-[0.6vh]' : 'mt-1 flex flex-col gap-1'}>
            {rest.map((m) => (
              <li key={m.id} className={`flex items-baseline justify-between gap-3 ${big ? 'text-[min(2vw,3.4vh)]' : 'text-sm'}`}>
                <span className="truncate font-semibold">
                  {m.a?.name} <span className="text-[#A3A6B1]">vs</span> {m.b?.name}
                </span>
                <span className={`flex-shrink-0 ${m.postponed ? 'text-[#F2C27A]' : 'text-[#A3A6B1]'} ${big ? 'text-[min(1.2vw,2vh)]' : 'text-xs'}`}>
                  {m.postponed ? 'waiting for a player' : m.name}
                </span>
              </li>
            ))}
          </ul>
          {more > 0 && <p className={`text-[#A3A6B1] ${big ? 'mt-[0.6vh] text-[min(1.2vw,2vh)]' : 'mt-1 text-xs'}`}>+{more} more</p>}
        </div>
      )}
    </div>
  );
}

/** Team challenges: every match with its time and lobby, in playing order. */
function MatchTimes({ bracket }: { bracket: Bracket }) {
  const rows = bracket.rounds
    .flatMap((r) => r.matches)
    .filter((m) => !m.bye && m.startsAt)
    .sort((x, y) => new Date(x.startsAt!).getTime() - new Date(y.startsAt!).getTime() || (x.lobby ?? '').localeCompare(y.lobby ?? ''));
  if (!rows.length) return null;
  const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  return (
    <section className="mt-8">
      <h2 className="font-heading text-xl font-bold">Match times</h2>
      <p className="mt-1 text-sm text-[#A3A6B1]">Be seated 5 minutes before. Late = you lose the match.</p>
      <div className="mt-3 overflow-hidden rounded-2xl border border-[#262932]">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#16181E] text-xs uppercase tracking-wider text-[#A3A6B1]">
            <tr><th className="px-3 py-2">Time</th><th className="px-3 py-2">Lobby</th><th className="px-3 py-2">Match</th></tr>
          </thead>
          <tbody className="divide-y divide-[#262932]">
            {rows.map((m) => (
              <tr key={m.id} className={m.winner ? 'text-[#8A8D99]' : ''}>
                <td className="whitespace-nowrap px-3 py-2.5 font-semibold tabular-nums">{time(m.startsAt!)}</td>
                <td className="px-3 py-2.5">{m.lobby ?? '–'}</td>
                <td className="px-3 py-2.5">
                  <span className="font-semibold">{m.a ? `#${m.a.number ?? ''} ${m.a.name}` : 'TBD'}</span> <span className="text-[#A3A6B1]">vs</span> <span className="font-semibold">{m.b ? `#${m.b.number ?? ''} ${m.b.name}` : 'TBD'}</span>
                  <span className="block text-xs text-[#A3A6B1]">{m.name}{m.bestOf > 1 ? ' · best of 3' : ''}{m.games?.length ? ` · ${m.games.map((g) => `${g.a ?? '-'}–${g.b ?? '-'}`).join(', ')}` : ''}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
