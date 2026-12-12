import Link from 'next/link';
import { CalendarClock, Gamepad2, Swords } from 'lucide-react';
import type { TeamChallengeConfig } from '@/challenges/types';

/**
 * How the challenge is run, in plain words, for people who already signed up: the day's timeline, the match rules,
 * and the invitation to bring one friend. Shown on "My entry" so nobody has to hunt for the rules page.
 */
export function DayPlan({ cfg }: { cfg: TeamChallengeConfig }) {
  return (
    <>
      <section className="rounded-3xl border border-[#2A2530] bg-[#141017] p-5" aria-labelledby="dayplan-h">
        <h2 id="dayplan-h" className="flex items-center gap-2 text-[18px] font-bold"><CalendarClock className="h-5 w-5 text-[#E8675D]" aria-hidden /> How the day runs</h2>
        <ol className="mt-3 flex flex-col divide-y divide-[#2A2530]">
          {cfg.timeline.map((t) => (
            <li key={t.time} className="flex gap-3 py-2.5 text-[15px]">
              <span className="w-[76px] shrink-0 font-bold tabular-nums text-[#F2C94C]">{t.time}</span>
              <span className="text-[#E6E2EA]">{t.text}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-[13px] text-[#A49EA9]">Your own match time is posted after the bracket is drawn. We email it to you.</p>
      </section>

      <section className="rounded-3xl border border-[#2A2530] bg-[#141017] p-5" aria-labelledby="format-h">
        <h2 id="format-h" className="flex items-center gap-2 text-[18px] font-bold"><Swords className="h-5 w-5 text-[#E8675D]" aria-hidden /> How each match is played</h2>
        <ul className="mt-3 flex flex-col gap-2.5 text-[15px] text-[#E6E2EA]">
          {cfg.launch ? (
            <>
              <li><b>Standard 5v5, first to 13 rounds.</b> No Swiftplay. At 12-12 you play on until one team leads by 2 rounds.</li>
              <li><b>Every match is 1 game</b>, except the <b>Grand Final</b>, which is a best of 3.</li>
              <li><b>Round of 16:</b> the coin-toss winner picks the map. The other team picks the side (attack or defence).</li>
              <li><b>Quarter-finals onward:</b> a map ban only if both teams agree and there is time. Otherwise the coin toss decides. A captain who wants a ban must come early and speak to the organisers and the other captain.</li>
              <li>Matches start on time. If your team is not ready 10 minutes after your wave starts, you lose the match.</li>
            </>
          ) : (
            <>
              <li><b>Every match is 1 game</b>, 5v5.</li>
              <li><b>Quarterfinals:</b> Swift Play. First team to win 5 rounds wins.</li>
              <li><b>Semifinals and final:</b> Standard Competitive. First team to win 13 rounds wins. At 12-12 you play on until one team leads by 2 rounds.</li>
              <li><b>Map:</b> coin toss. The team that wins the toss picks the map. The other team picks its starting side (attack or defense).</li>
              <li>If <b>both teams agree</b>, the semifinals and final can be Swift Play instead. Both captains must agree before the match starts.</li>
              <li>Matches start on time. If your team is not seated 5 minutes after your match time, you lose the match.</li>
            </>
          )}
        </ul>
        <Link href={`/challenge/${cfg.slug}#rules`} className="mt-2 inline-flex min-h-[44px] items-center font-semibold text-[#E8675D] underline">Read every rule</Link>
      </section>

      {cfg.venue.bookingSlug && (
        <section className="rounded-3xl border border-[#2A2530] bg-[#141017] p-5" aria-labelledby="friend-h">
          <h2 id="friend-h" className="flex items-center gap-2 text-[18px] font-bold"><Gamepad2 className="h-5 w-5 text-[#E8675D]" aria-hidden /> Bring a +1 friend</h2>
          <p className="mt-2 text-[15px] text-[#E6E2EA]">A friend can come along to watch your matches and cheer. While they wait, they can play GTA 6 at {cfg.venue.shortName}. Book their slot on KHEL-O before the day.</p>
          <Link href={`/cafe/${cfg.venue.bookingSlug}`} className="mt-3 inline-flex min-h-[44px] items-center font-bold text-[#E8675D] underline">See {cfg.venue.shortName} slots</Link>
        </section>
      )}
    </>
  );
}
