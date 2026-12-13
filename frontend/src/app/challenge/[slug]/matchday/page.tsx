import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Clock, MapPin, ShieldAlert, Smartphone, TriangleAlert } from 'lucide-react';
import { teamChallengeConfig } from '@/challenges';
import { fightFont } from '@/components/challenge/ChallengeHero';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const cfg = teamChallengeConfig((await params).slug);
  if (!cfg) return { title: 'Match day', robots: { index: false } };
  return {
    title: `Match day guide · ${cfg.title}`,
    description: 'Check-in at 11 AM, where to go, what to bring and how every match works. Be on time: a late team loses by walkover.',
    robots: { index: false, follow: false },
  };
}

/** One page for the players, to share in the WhatsApp group: when, where, what to bring, how the matches work. */
export default async function MatchDayPage({ params }: PageProps) {
  const { slug } = await params;
  const cfg = teamChallengeConfig(slug);
  if (!cfg) notFound();
  const format = cfg.rules.find((g) => g.group === 'Match format')?.items ?? [];
  const during = cfg.rules.find((g) => g.group === 'During the game')?.items ?? [];
  const conduct = cfg.rules.find((g) => g.group === 'Conduct at the cafe')?.items ?? [];
  const card = 'rounded-2xl border border-[#2A2530] bg-[#141017] p-4';
  return (
    <div className="min-h-screen bg-[#0A0809] text-[#F4F1EC]">
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 pb-16 pt-8">
        <div>
          <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-[#E8675D]">Match day guide</p>
          <h1 className={`${fightFont.className} mt-1 text-[clamp(38px,11vw,56px)] font-bold uppercase leading-[0.92]`}>{cfg.titleTop} {cfg.titleBottom}</h1>
          <p className="mt-2 text-[16px] text-[#DCD7E0]">{cfg.edition.dateShort} · {cfg.venue.name}, Gachibowli</p>
        </div>

        <section className="rounded-2xl border border-[#D0463C]/60 bg-[#2A1214] p-4" aria-label="Be on time">
          <p className="flex items-center gap-2 text-[18px] font-bold text-[#FFB4AC]"><TriangleAlert className="h-5 w-5" aria-hidden /> Be on time</p>
          <p className="mt-1 text-[17px] font-semibold leading-snug">Check-in starts at 11:00 AM and closes at 11:45 AM.</p>
          <p className="mt-2 text-[16px] leading-snug text-[#F4D9D5]">
            Matches start on time and do not wait. If your team is not seated and ready 5 minutes after your match time, <b>the other team wins by default (walkover)</b>.
          </p>
        </section>

        <section className="rounded-2xl border border-[#D0463C]/60 bg-[#2A1214] p-4" aria-label="House rules">
          <p className="flex items-center gap-2 text-[18px] font-bold text-[#FFB4AC]"><ShieldAlert className="h-5 w-5" aria-hidden /> House rules: break them and you are out</p>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[15.5px] leading-snug text-[#F4D9D5]">
            {conduct.map((x) => <li key={x}>{x}</li>)}
          </ul>
        </section>

        <section className={card} aria-label="Venue">
          <p className="flex items-center gap-2 text-[18px] font-bold"><MapPin className="h-5 w-5 text-[#E8675D]" aria-hidden /> Where</p>
          <p className="mt-2 text-[17px] font-semibold">{cfg.venue.name}</p>
          <p className="text-[15px] leading-snug text-[#C4BFC8]">{cfg.venue.address}</p>
          <a href={cfg.venue.googleMapsUrl} target="_blank" rel="noopener noreferrer"
            className="vx-corner-sm mt-3 flex h-14 items-center justify-center gap-2 bg-[#D0463C] px-5 text-[17px] font-bold text-white hover:bg-[#B93C33]">
            <MapPin className="h-5 w-5" aria-hidden /> Open in Google Maps
          </a>
          <p className="mt-2 text-[13.5px] text-[#9A94A0]">It is on the third floor. Leave early for parking and the lift.</p>
        </section>

        <section className={card} aria-label="What to bring">
          <p className="flex items-center gap-2 text-[18px] font-bold"><Smartphone className="h-5 w-5 text-[#E8675D]" aria-hidden /> What to bring</p>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[15.5px] leading-snug text-[#DCD7E0]">
            <li>Your phone, charged. Show your check-in QR from <b>My entry</b> at the desk.</li>
            <li>Your own Riot account (Riot ID and password). Riot may send a login code to your email, so keep your phone with you.</li>
            <li>Be at the cafe ready to play. You get a wristband at check-in. Wear it all day.</li>
            <li>Nothing else. We provide the gaming PCs, mouse, keyboard and headset. Do not bring a PC or laptop.</li>
          </ul>
          <Link href={`/challenge/${cfg.slug}/me`} className="mt-3 flex min-h-[48px] items-center justify-center rounded-xl border border-white/25 text-[15px] font-semibold hover:bg-white/10">Open My entry (QR and match time)</Link>
        </section>

        <section className={card} aria-label="Match format">
          <p className="flex items-center gap-2 text-[18px] font-bold"><Clock className="h-5 w-5 text-[#E8675D]" aria-hidden /> How the matches work</p>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[15.5px] leading-snug text-[#DCD7E0]">
            {format.map((x) => <li key={x}>{x}</li>)}
            {during.slice(0, 4).map((x) => <li key={x}>{x}</li>)}
          </ul>
          <Link href={`/challenge/${cfg.slug}/bracket`} className="mt-3 flex min-h-[48px] items-center justify-center rounded-xl bg-[#25D366] text-[15.5px] font-bold text-[#06210F]">See the bracket and your match time</Link>
          <Link href={`/challenge/${cfg.slug}/rules`} className="mt-2 flex min-h-[44px] items-center justify-center text-[14.5px] font-semibold text-[#E8675D] underline underline-offset-4">Read all the rules</Link>
        </section>
      </main>
    </div>
  );
}
