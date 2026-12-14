'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertTriangle, Check, Copy, Download, ExternalLink, Mail, ScanLine, Search, Shuffle, Users } from 'lucide-react';
import { getBracket, type Bracket, type BracketMatch } from '@/lib/api/challenges';
import { teamChallengeConfig } from '@/challenges';
import { Roster, TeamBracket, matchNumbers } from '@/components/challenge/team/TeamBracket';
import { adminTeams, downloadTeamsCsv, type DeskTeam, type Member, type TeamDesk } from '@/lib/api/teamChallenges';
import { FunnelPanel } from './FunnelPanel';
import { FollowUps } from './FollowUpQueue';
import { RefundNeeded } from './RefundNeeded';
import { Arranger } from './Arranger';
import { WaitlistMessages } from './WaitlistMessages';
import { InviteToNext, type InvitePerson } from './InviteToNext';
import { TeamEditor } from './TeamEditor';
import { FairDrawPanel } from './FairDrawPanel';
import { SoloTeams } from './SoloTeams';
import { Interested } from './Interested';
import { ResultsPanel } from './ResultsPanel';

type Tab = 'teams' | 'solos' | 'waitlist' | 'next' | 'checkin' | 'draw' | 'rewards' | 'removed';

const btn = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-caption font-semibold text-text-primary hover:bg-surface disabled:opacity-50';
const btnPrimary = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-caption font-semibold text-white hover:bg-primary/90 disabled:opacity-50';
const input = 'h-10 rounded-xl border border-border bg-card px-3 text-body-sm text-text-primary';

/** 1.0 -> 2.0 invites, one per role. Words: "rewards", never free seats, no reserved spots we don't hold.
 *  The link is always the full https:// address on its own last line, so WhatsApp loads the banner. */
function inviteToTwoPointO({ first, team, role }: InvitePerson): string {
  const t = team || 'your team';
  const facts = 'VALO 2.0 is open and you are hearing it first. Sat 2 and Sun 3 Jan at XQZ, 16 teams, rewards worth ₹8,000. 540Hz monitors, RTX 5060 Ti PCs and Logitech Pro X Superlight 2 mice, all provided.';
  const ask = (lead: string) => `${lead} And if you know another team, or a few friends who want in, bring them along. Solo players are welcome too.`;
  const link = 'https://khel-o.com/c/valo2-teams';
  switch (role) {
    case 'champion':
      return `Hey ${first}, Team ${t} won VALO 1.0 and we are still talking about it. Thank you for making it such a good night.

${facts}

${ask(`It would not be 2.0 without the champions. Can you bring ${t} back to defend the title?`)}

${link}`;
    case 'runnerUp':
      return `Hey ${first}, ${t} came so close in VALO 1.0. Thank you for the games, they were some of the best of the night.

${facts} NHK will be there to defend.

${ask(`We would really love to have ${t} back for the rematch. Can you get the team together?`)}

${link}`;
    case 'captain':
      return `Hey ${first}, thank you for bringing ${t} to VALO 1.0.

${facts}

${ask(`We would really love to host ${t} again and see you all back. Could you get the team together and help us out?`)}

${link}`;
    case 'player':
      return `Hey ${first}, you played VALO 1.0 with ${t}. Thank you for coming.

${facts}

${ask(`We would really love to see ${t} back. Could you get your team together and help us out?`)}

${link}`;
    case 'waitlist':
      return `Hey ${first}, sorry we could not get you into VALO 1.0. It was full.

We are telling you first because you waited. ${facts}

There are only 16 team spots, so please register early. Solo is fine, we will put you in a team.

https://khel-o.com/c/valo2-waitlist`;
    default:
      return `Hey ${first}, you were with us for VALO 1.0, so you are hearing it first.

${facts}

Bring your team, or sign up solo and we will put you in one.

${link}`;
  }
}

type TeamMessage = (t: DeskTeam, m: { fullName: string; role?: string }) => string;

/** The message that opens when you tap WhatsApp on a team card or a player. After an edition with a next one,
 *  it is that person's invite to the next edition (champions, runners-up, captains, players, waitlist). */
function deskMessage(desk: TeamDesk, slug: string, title: string, waitlisted = false): TeamMessage {
  const hasNext = !!teamChallengeConfig(slug)?.nextEditionSlug;
  const top = desk.rewards.ready ? desk.rewards.top?.id : undefined;
  const second = desk.rewards.ready ? desk.rewards.second?.id : undefined;
  const first = (n: string) => n.trim().split(/\s+/)[0] || 'there';
  return (t, m) => {
    if (!hasNext) return `Hi ${first(m.fullName)}, this is KHEL-O about your team ${t.name} for ${title}.`;
    const role: InvitePerson['role'] = waitlisted ? 'waitlist' : t.id === top ? 'champion' : t.id === second ? 'runnerUp' : m.role === 'captain' ? 'captain' : 'player';
    return inviteToTwoPointO({ first: first(m.fullName), team: t.name, role });
  };
}

function rupees(n: number) {
  return `₹${n.toLocaleString('en-IN')}`;
}

/** The team challenge desk: teams, solos, waitlist, refunds, check-in, draw, times, results. */
export default function TeamDeskPage() {
  const { id } = useParams<{ id: string }>();
  const [desk, setDesk] = useState<TeamDesk | null>(null);
  const [bracket, setBracket] = useState<Bracket | null>(null);
  const [tab, setTab] = useState<Tab>('teams');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.ok ? 4000 : 8000);
    return () => clearTimeout(t);
  }, [msg]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await adminTeams.desk(id);
      setDesk(d);
      if (d.challenge.drawnAt) setBracket(await getBracket(d.challenge.slug));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message || 'Could not load the desk.' });
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>, done: string, quietCodes: string[] = []): Promise<string | null> => {
    setBusy(key);
    setMsg(null);
    try {
      const r = await fn();
      if (r && typeof r === 'object' && 'teams' in (r as object) && 'stats' in (r as object)) setDesk(r as TeamDesk);
      await load();
      setMsg({ ok: true, text: done });
      return null;
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'ERROR';
      if (!quietCodes.includes(code)) setMsg({ ok: false, text: (e as Error).message || 'That didn’t work.' });
      return code;
    } finally {
      setBusy(null);
    }
  };

  if (!desk) return <div className="p-6 text-text-secondary">{msg?.text ?? 'Loading the desk…'}</div>;
  const { stats, challenge: c, money } = desk;
  // Count the same teams the challenge list counts: real ones plus practice ones.
  const practiceTeams = stats.teamsWithTest - stats.teams;
  const teamCount = stats.teamsWithTest;

  const tabs: [Tab, string][] = [
    ['teams', stats.maxTeams === null ? `Teams ${teamCount}` : `Teams ${teamCount}/${stats.maxTeams}`],
    ['solos', `Solos ${desk.solos.filter((s) => s.status === 'active').length}`],
    ['waitlist', `Waitlist ${desk.waitlist.length + stats.solosWaitlist}`],
    ['next', `Next challenge ${desk.interested.length}`],
    ['checkin', 'Check-in'],
    ['draw', c.drawnAt ? 'Bracket & results' : 'Draw'],
    ['rewards', 'Rewards'],
    ['removed', `Removed ${desk.removed.length}`],
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/admin/challenges/${id}`} className="text-caption font-semibold text-text-secondary hover:text-text-primary">← Challenge</Link>
      </div>
      <h1 className="mt-2 font-heading text-h3 font-bold text-text-primary">{c.title}: team desk</h1>
      <p className="text-body-sm text-text-secondary">{c.cafe} · {new Date(c.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} · status {c.status}</p>

      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Stat label={practiceTeams > 0 ? `Teams (${practiceTeams} practice)` : 'Paid teams'} value={stats.maxTeams === null ? String(teamCount) : `${teamCount} / ${stats.maxTeams}`} />
        <Stat label="Paying now (held)" value={String(stats.holding)} />
        <Stat label="Solos without team" value={String(stats.solosWaiting)} />
        <Stat label="Waitlist teams" value={String(stats.waitlistTeams)} />
        <Stat label="Money in" value={`${rupees(money.paid)}${money.refunded ? ` (−${rupees(money.refunded)})` : ''}`} />
      </dl>
      {teamCount < desk.config.minTeams && (
        <p className="mt-3 rounded-xl bg-warning/10 px-3 py-2 text-body-sm text-text-primary">
          {desk.config.minTeams - teamCount} more teams needed for the minimum of {desk.config.minTeams}. Below that, cancel and refund everyone (bottom of Teams).
        </p>
      )}

      <RefundNeeded
        rows={desk.refundNeeded}
        busy={busy}
        onResolve={(pid, refundId) => act(`rd${pid}`, () => adminTeams.resolveRefund(id, pid, refundId), 'Marked as refunded. Recorded in the audit log.')}
      />

      <FollowUps id={id} link={`https://khel-o.com/challenge/${c.slug}`} closes={closesLabel(teamChallengeConfig(c.slug)?.dates.registrationCloses)} />
      <FunnelPanel id={id} />
      {teamChallengeConfig(c.slug)?.nextEditionSlug && (
        <InviteToNext
          desk={desk}
          slug={c.slug}
          nextSlug={teamChallengeConfig(c.slug)!.nextEditionSlug!}
          message={inviteToTwoPointO}
        />
      )}

      {desk.practiceAllowed && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-primary/40 p-3">
          <p className="mr-auto text-body-sm text-text-primary">
            <b>Practice run (dev only).</b>{' '}
            {desk.practicePlayers > 0 ? `${desk.practicePlayers} practice players are in. Run the day, then clear them.` : 'Add made-up teams to rehearse check-in, the draw and rewards.'}
          </p>
          <button type="button" className={btnPrimary} disabled={busy === 'pfill'}
            onClick={() => act('pfill', () => adminTeams.fillPractice(id), 'Added 8 full teams, 1 team of 2 and 2 solo players.')}>Add practice teams</button>
          <button type="button" className={btn} disabled={busy === 'pclear' || desk.practicePlayers === 0}
            onClick={() => act('pclear', () => adminTeams.clearPractice(id), 'Practice teams removed.')}>Clear practice teams</button>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => downloadTeamsCsv(id, c.slug)}><Download className="h-4 w-4" /> CSV</button>
        <a className={`${btn} !bg-primary !text-white`} href={`/challenge/${c.slug}/scan`}><ScanLine className="h-4 w-4" /> Scan QR</a>
        <a className={btn} href={`/challenge/${c.slug}`} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Public page</a>
        <a className={btn} href={`/challenge/${c.slug}/bracket?projector=1`} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Projector</a>
      </div>

      <nav className="mt-5 flex gap-1 overflow-x-auto border-b border-border" aria-label="Desk sections">
        {tabs.map(([t, label]) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={`min-h-[44px] whitespace-nowrap border-b-2 px-3 text-body-sm font-semibold ${tab === t ? 'border-primary text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary'}`}>
            {label}
          </button>
        ))}
      </nav>

      {msg && (
        <p role="status" className={`fixed bottom-24 left-1/2 z-[400] w-max max-w-[92vw] -translate-x-1/2 rounded-xl px-4 py-2.5 text-body-sm font-semibold shadow-xl md:bottom-8 ${msg.ok ? 'bg-[#17141A] text-white' : 'bg-error text-white'}`}>
          {msg.text}
        </p>
      )}

      <div className="mt-4">
        {tab === 'teams' && (
          <>
            <NeedsAttention desk={desk} busy={busy} id={id} act={act} goSolos={() => setTab('solos')} />
            <TeamList list={desk.teams} message={deskMessage(desk, c.slug, c.title)} empty="No paid teams yet." editor={(t) => <TeamEditor t={t} id={id} act={act} busy={busy} />} render={(t) => (
              <TeamActions t={t} slug={c.slug} busy={busy} onRefund={(reason) => act(`r${t.id}`, () => adminTeams.refundTeam(id, t.id, reason), `Refunded ${t.name}.`)} />
            )} />
            <CancelAll busy={busy === 'cancel'} onCancel={(reason) => act('cancel', () => adminTeams.cancelAll(id, reason), 'Challenge cancelled. Refunds sent.')} />
          </>
        )}
        {tab === 'solos' && (
          <div className="flex flex-col gap-5">
            <SoloTeams desk={desk} />
            <Solos desk={desk} busy={busy} act={act} id={id} />
          </div>
        )}
        {tab === 'rewards' && <RewardsDesk desk={desk} slug={c.slug} />}
        {tab === 'waitlist' && (
          <>
            <WaitlistMessages desk={desk} slug={c.slug} community={teamChallengeConfig(c.slug)?.links.communityInvite ?? 'https://khel-o.com/community'} />
            <TeamList list={desk.waitlist} message={deskMessage(desk, c.slug, c.title, true)} empty="No teams on the waitlist." editor={(t) => <TeamEditor t={t} id={id} act={act} busy={busy} />} render={(t) => (
              <button type="button" className={t.offered ? btn : btnPrimary} disabled={busy === `o${t.id}` || (!t.offered && (stats.spotsLeft ?? 1) <= 0)}
                onClick={() => act(`o${t.id}`, () => adminTeams.offer(id, t.id, !t.offered), t.offered ? 'Offer taken back.' : `Offered a slot to ${t.name}. Message the captain to pay on “My entry”.`)}>
                {t.offered ? 'Take back offer' : 'Offer slot'}
              </button>
            )} />
            {desk.solos.filter((s) => s.status === 'waitlist').length > 0 && (
              <div className="mt-4">
                <h2 className="text-body font-bold text-text-primary">Solos on the waitlist</h2>
                <ul className="mt-2 flex flex-col gap-1">
                  {desk.solos.filter((s) => s.status === 'waitlist').map((s) => <li key={s.id} className="text-body-sm text-text-primary">{s.fullName} · {s.riotId} · {s.phone}</li>)}
                </ul>
              </div>
            )}
          </>
        )}
        {tab === 'next' && <Interested desk={desk} />}
        {tab === 'checkin' && (
          <CheckinDesk desk={desk} busy={busy}
            onToggle={(pid, present) => act(`c${pid}`, () => adminTeams.checkin(id, pid, present), present ? 'Checked in.' : 'Check-in undone.')}
            onTeam={(t) => act(`ct${t.id}`, async () => {
              for (const m of t.members) if (m.status === 'active' && !m.checkedIn) await adminTeams.checkin(id, m.id, true);
            }, `${t.name} checked in.`)} />
        )}
        {tab === 'draw' && (
          <DrawDesk desk={desk} bracket={bracket} busy={busy}
            onWin={(m, side) => act(`s${m.id}`, () => adminTeams.result(id, m.id, side, []), `${(side === 'a' ? m.a : m.b)?.name} won. Tap Undo if that was wrong.`)}
            onDraw={(redo, early, slots, opts) => act('draw', () => adminTeams.draw(id, redo, early, slots, opts), opts?.notify === false ? 'Bracket drawn. Nobody was emailed. Times and lobbies are set.' : 'Bracket drawn. Times and lobbies are set.')}
            onTime={(mid, at, lobby) => act(`t${mid}`, () => adminTeams.matchTime(id, mid, at, lobby), 'Time saved.')}
            onResult={(mid, w, games) => act(`s${mid}`, () => adminTeams.result(id, mid, w, games), 'Result saved.')}
            onClear={(mid) => act(`c${mid}`, () => adminTeams.clearResult(id, mid), 'Result cleared. Enter it again.')}
            onFinished={async () => { await load(); setMsg({ ok: true, text: 'Finished. The results are public and the rewards are made.' }); }} />
        )}
        {tab === 'removed' && <TeamList list={desk.removed} empty="Nobody removed." render={(t) => <span className="text-caption text-text-secondary">{t.refunded ? 'Refunded' : t.status}</span>} />}
      </div>
    </div>
  );
}

/** Who earned what. The amounts are for the admin only: the public pages say "rewards worth" the total. */
function RewardsDesk({ desk, slug }: { desk: TeamDesk; slug: string }) {
  const cfg = teamChallengeConfig(slug);
  const r = desk.rewards;
  const [top, second] = cfg?.prizes ?? [];
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="text-body font-bold text-text-primary">Rewards (admin only)</h2>
      <p className="mt-1 text-body-sm text-text-secondary">
        Public pages say “exciting rewards worth {rupees(cfg?.prizeTotal ?? 0)}”. Nobody sees the split but you.
      </p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-3">
        <li className="rounded-xl bg-surface p-3"><span className="block text-caption text-text-secondary">Top team · {top ? rupees(top.cash) : ''}</span>
          <b className="text-text-primary">{r.ready && r.top ? r.top.name : 'After the final'}</b></li>
        <li className="rounded-xl bg-surface p-3"><span className="block text-caption text-text-secondary">Second team · {second ? rupees(second.cash) : ''}</span>
          <b className="text-text-primary">{r.ready && r.second ? r.second.name : 'After the final'}</b></li>
        <li className="rounded-xl bg-surface p-3"><span className="block text-caption text-text-secondary">Semi-finalists · Khelo coupons</span>
          <b className="text-text-primary">{r.ready && r.semis.length ? r.semis.map((t) => t.name).join(', ') : 'After the semi-finals'}</b></li>
      </ul>
      <p className="mt-3 text-body-sm text-text-secondary">
        {r.ready
          ? 'Pay the two cash rewards by hand and give the coupons from Khelo. Message each team captain from the Teams tab.'
          : 'This fills in by itself when the final has a result (Draw tab → Bracket & results).'}
      </p>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2">
      <dt className="text-caption text-text-secondary">{label}</dt>
      <dd className="text-body font-bold tabular-nums text-text-primary">{value}</dd>
    </div>
  );
}

function closesLabel(iso?: string | null): string {
  if (!iso) return 'when sign-ups close';
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

const waLink = (phone?: string | null, text?: string) =>
  `https://wa.me/${(phone ?? '').replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

/** One card per team: name, count and money on one line, a WhatsApp button for the captain,
 *  players as short rows. The long details (Instagram, college, taps, answers) open on demand. */
function TeamList({ list, empty, render, editor, message }: { list: DeskTeam[]; empty: string; render: (t: DeskTeam) => React.ReactNode; editor?: (t: DeskTeam) => React.ReactNode; message?: TeamMessage }) {
  if (!list.length) return <p className="text-body-sm text-text-secondary">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {list.map((t) => (
        <li key={t.id} className="min-w-0 rounded-2xl border border-border bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-body font-bold text-text-primary">
              #{t.number} {t.name}
              <span className={`ml-2 rounded-full px-2 py-0.5 text-caption font-bold ${t.players >= t.size ? 'bg-success/15 text-success' : 'bg-warning/15 text-text-primary'}`}>{t.players}/{t.size}{t.subs ? ` +${t.subs}` : ''}</span>
              {t.kind === 'solo_group' && <span className="ml-1.5 rounded-full bg-surface px-2 py-0.5 text-caption font-semibold text-text-secondary">from solos</span>}
              {t.isTest && <span className="ml-1.5 rounded-full bg-warning/15 px-2 py-0.5 text-caption font-semibold">test</span>}
              <span className="block text-caption font-normal text-text-secondary">
                {t.paid ? `Paid ${rupees(t.amount ?? 0)}` : t.refunded ? 'Refunded' : 'Not paid'}
                {t.captain ? ` · captain ${t.captain.name}` : ''}
                {t.checkedIn ? ` · ${t.checkedIn} checked in` : ''}{t.present ? ' · PRESENT' : ''}
              </span>
            </p>
            <div className="flex flex-wrap gap-2">
              {t.captain?.phone && (
                <a className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#25D366] px-3 text-caption font-bold text-[#06210F] hover:bg-[#3BE07A]"
                  href={waLink(t.captain.phone, message ? message(t, { fullName: t.captain.name, role: 'captain' }) : `Hi ${t.captain.name.split(' ')[0]}, this is KHEL-O about your team ${t.name}.`)} target="_blank" rel="noopener noreferrer">
                  <WaGlyph /> Contact captain
                </a>
              )}
              {render(t)}
            </div>
          </div>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {t.members.map((m) => <MemberLine key={m.id} m={m} text={message?.(t, m)} />)}
          </ul>
          {editor?.(t)}
        </li>
      ))}
    </ul>
  );
}

function WaGlyph() {
  return <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2s-1 .3-3.4-.7a11.7 11.7 0 0 1-4.6-4.1c-.4-.5-1-1.5-1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.7-.1l.9-1.1c.2-.3.4-.2.7-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3Z" /></svg>;
}

const ABOUT_LABEL: Record<string, string> = {
  instagram: 'Instagram', whatsapp: 'WhatsApp group', friend: 'a friend', cafe: 'the cafe', college: 'college', google: 'Google', played_before: 'played 1.0', other: 'somewhere else',
  yes: 'would recommend', maybe: 'maybe recommend', no: 'not yet recommend', spread: 'share', volunteer: 'help at events', content: 'make clips', cafe_intro: 'knows a cafe owner',
};

function MemberLine({ m, text }: { m: Member; text?: string }) {
  const out = m.status !== 'active' && m.status !== 'waitlist';
  const about = m.about ? [m.about.heard && `heard via ${ABOUT_LABEL[m.about.heard] ?? m.about.heard}`, m.about.recommend && ABOUT_LABEL[m.about.recommend], ...(m.about.help ?? []).map((h) => ABOUT_LABEL[h] ?? h)].filter(Boolean).join(' · ') : '';
  return (
    <li className={`min-w-0 rounded-xl bg-surface px-3 py-1.5 text-body-sm ${out ? 'opacity-50 line-through' : ''}`}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate">
          <span className="font-semibold text-text-primary">{m.fullName}</span>
          <span className="ml-1.5 text-caption text-text-secondary">{m.role === 'player' ? '' : m.role} {m.rank ?? ''}</span>
        </span>
        {m.checkedIn && <span className="rounded-full bg-success/15 px-1.5 text-caption font-bold text-success">in</span>}
        {m.phone && (
          <a className="flex h-8 w-8 flex-none items-center justify-center rounded-lg text-[#128C4A] hover:bg-card" href={waLink(m.phone, text)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${m.fullName}`}>
            <WaGlyph />
          </a>
        )}
      </div>
      <details className="text-caption text-text-secondary">
        <summary className="cursor-pointer select-none">{m.riotId}</summary>
        <span className="block break-words">
          {m.phone}{m.email ? ` · ${m.email}` : ''}{m.instagram ? ` · @${m.instagram}` : ''}{m.college ? ` · ${m.college}` : ''}{m.peakRank ? ` · peak ${m.peakRank}` : ''}{m.playStyle ? ` · ${m.playStyle}` : ''}{m.addedBy && m.addedBy !== 'self' ? ` · added by ${m.addedBy}` : ''}
        </span>
        <span className="block">Community {m.tappedCommunity ? '✓' : '–'} · IG Khelo {m.tappedInstaKhelo ? '✓' : '–'} · IG venue {m.tappedInstaVenue ? '✓' : '–'}</span>
        {about && <span className="block">{about}</span>}
      </details>
    </li>
  );
}

function ago(iso: string | null) {
  if (!iso) return null;
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000);
  return h < 1 ? 'just now' : h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

/** Teams still short of players: who to chase, and what to do about each. */
function NeedsAttention({ desk, busy, id, act, goSolos }: {
  desk: TeamDesk; busy: string | null; id: string; goSolos: () => void;
  act: (key: string, fn: () => Promise<unknown>, done: string) => Promise<unknown>;
}) {
  const size = desk.config.size;
  const short = desk.teams.filter((t) => t.kind === 'team' && t.paid && t.players < size);
  const [refunding, setRefunding] = useState<string | null>(null);
  const [reason, setReason] = useState('Team did not get enough players');
  const waitingSolos = desk.solos.filter((x) => x.status === 'active' && x.paid).length;
  if (short.length === 0 && waitingSolos === 0) return null;
  return (
    <section className="mb-5 rounded-2xl border border-warning/50 bg-warning/10 p-4" aria-label="Teams that need attention">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-body font-bold text-text-primary">
          <AlertTriangle className="h-5 w-5 text-warning" aria-hidden />{' '}
          {short.length === 0 ? 'Solo players are waiting' : `${short.length} ${short.length === 1 ? 'team needs' : 'teams need'} more players`}
        </h2>
        {short.length > 0 && <button type="button" className={btnPrimary} disabled={busy === 'remind-all'}
          onClick={() => act('remind-all', () => adminTeams.remindCaptains(id), 'Reminder emails sent to the captains (a captain gets one every 6 hours at most).')}>
          <Mail className="h-4 w-4" /> Email all captains
        </button>}
      </div>
      {waitingSolos > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-card px-3 py-2 text-body-sm text-text-primary">
          <b>{waitingSolos} solo {waitingSolos === 1 ? 'player has' : 'players have'} no team yet.</b>
          Put them in a short team, group them into a new one, or refund them after sign-ups close.
          <button type="button" className={btn} onClick={goSolos}>Open Solos</button>
        </p>
      )}
      <p className="mt-1 text-body-sm text-text-secondary">
        Chase them by WhatsApp or email. Still short on match day? Place a paid solo player into the team, let them play a player short (a team is
        here once most of its players check in), or remove the team and refund it.
      </p>
      <ul className="mt-3 flex flex-col gap-2">
        {short.map((t) => (
          <li key={t.id} className="rounded-xl bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-body-sm text-text-primary">
                <b>#{t.number} {t.name}</b> · {t.players}/{size} players
                {t.captain && <> · captain {t.captain.name}</>}
                <span className="block text-caption text-text-secondary">
                  {t.lastRemindedAt ? `Last emailed ${ago(t.lastRemindedAt)}` : 'Not emailed yet'}
                </span>
              </p>
              <div className="flex flex-wrap gap-2">
                {t.captain && (
                  <a className={btn} target="_blank" rel="noopener noreferrer"
                    href={`https://wa.me/${t.captain.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Hi ${t.captain.name.split(' ')[0]}, your team ${t.name} has ${t.players} of ${size} players for the Khelo Valorant challenge. Please send your teammate link so they can join.`)}`}>
                    WhatsApp captain
                  </a>
                )}
                <button type="button" className={btn} disabled={busy === `m${t.id}`}
                  onClick={() => act(`m${t.id}`, () => adminTeams.remindOne(id, t.id), `Emailed the captain of ${t.name}.`)}>
                  <Mail className="h-4 w-4" /> Email
                </button>
                <button type="button" className={btn} onClick={goSolos}>Place a solo</button>
                <button type="button" className={btn} onClick={() => setRefunding(refunding === t.id ? null : t.id)}>Remove &amp; refund</button>
              </div>
            </div>
            {refunding === t.id && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input className={`${input} min-w-0 flex-1`} aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
                <button type="button" className={btnPrimary} disabled={!reason.trim() || busy === `r${t.id}`}
                  onClick={() => act(`r${t.id}`, () => adminTeams.refundTeam(id, t.id, reason.trim()), `Refunded ${t.name}.`).then(() => setRefunding(null))}>
                  Refund {rupees(t.amount ?? 0)}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function TeamActions({ t, slug, busy, onRefund }: { t: DeskTeam; slug: string; busy: string | null; onRefund: (reason: string) => void }) {
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState('');
  const [copied, setCopied] = useState(false);
  const link = t.inviteCode ? `${window.location.origin}/challenge/${slug}/invite/${t.inviteCode}` : null;
  return (
    <>
      {link && (
        <button type="button" className={btn} onClick={() => navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} Invite link
        </button>
      )}
      {t.paid && !confirm && <button type="button" className={btn} onClick={() => setConfirm(true)}>Refund team</button>}
      {confirm && (
        <span className="flex flex-wrap items-center gap-2">
          <input className={input} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button type="button" className={btnPrimary} disabled={!reason.trim() || busy === `r${t.id}`} onClick={() => onRefund(reason.trim())}>Refund {rupees(t.amount ?? 0)}</button>
          <button type="button" className={btn} onClick={() => setConfirm(false)}>No</button>
        </span>
      )}
    </>
  );
}

function CancelAll({ busy, onCancel }: { busy: boolean; onCancel: (reason: string) => void }) {
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [reason, setReason] = useState('');
  return (
    <div className="mt-8 rounded-2xl border border-error/40 p-4">
      <p className="text-body font-bold text-text-primary">Cancel the challenge</p>
      <p className="text-body-sm text-text-secondary">Refunds every payment in full and emails everyone. Use it only if too few teams joined to run the day.</p>
      {!open ? (
        <button type="button" className={`${btn} mt-3 text-error`} onClick={() => setOpen(true)}>Cancel and refund everyone</button>
      ) : (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input className={input} placeholder="Reason (in the email)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <input className={input} placeholder="Type CANCEL" value={word} onChange={(e) => setWord(e.target.value)} />
          <button type="button" className="inline-flex min-h-[40px] items-center rounded-xl bg-error px-3 text-caption font-semibold text-white disabled:opacity-50"
            disabled={word !== 'CANCEL' || !reason.trim() || busy} onClick={() => onCancel(reason.trim())}>Cancel challenge</button>
        </div>
      )}
    </div>
  );
}

function Solos({ desk, busy, act, id }: { desk: TeamDesk; busy: string | null; act: (k: string, fn: () => Promise<unknown>, done: string) => Promise<unknown>; id: string }) {
  const solos = desk.solos.filter((s) => s.status === 'active');
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [refundFor, setRefundFor] = useState<string | null>(null);
  const [reason, setReason] = useState('No team could be made');
  const short = desk.teams.filter((t) => t.players < desk.config.size);
  const toggle = (pid: string) => setPicked((p) => (p.includes(pid) ? p.filter((x) => x !== pid) : p.length >= desk.config.size ? p : [...p, pid]));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body-sm text-text-secondary">
        Pick {desk.config.size} solos to make a team (it gets the next free slot), or put one solo into a team that is short.
        Solos left without a team get a full refund after sign-ups close.
      </p>
      {solos.length === 0 && <p className="text-body-sm text-text-secondary">No solo players waiting.</p>}
      <ul className="flex flex-col gap-2">
        {solos.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3 py-2">
            <input type="checkbox" className="h-5 w-5" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} aria-label={`Pick ${s.fullName}`} />
            <span className="min-w-0 flex-1 text-body-sm">
              <b className="text-text-primary">{s.fullName}</b> <span className="text-text-secondary">· {s.riotId} · {s.rank} · {s.playStyle ?? 'any style'} · {s.phone}</span>
            </span>
            {short.length > 0 && (
              <select className={input} defaultValue="" onChange={(e) => e.target.value && act(`p${s.id}`, () => adminTeams.placeSolo(id, s.id, e.target.value), `${s.fullName} added to the team.`)} aria-label="Put into a team">
                <option value="">Put into team…</option>
                {short.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.players}/{desk.config.size})</option>)}
              </select>
            )}
            {s.paid && refundFor !== s.id && <button type="button" className={btn} onClick={() => setRefundFor(s.id)}>Refund</button>}
            {refundFor === s.id && (
              <span className="flex gap-2">
                <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
                <button type="button" className={btnPrimary} disabled={busy === `rs${s.id}`} onClick={() => act(`rs${s.id}`, () => adminTeams.refundSolo(id, s.id, reason), `Refunded ${s.fullName}.`)}>Refund ₹{desk.config.priceSolo}</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {solos.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <input className={input} placeholder="Team name (empty = Solo Squad N)" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" className={btnPrimary} disabled={picked.length < 2 || busy === 'mk'}
            onClick={() => act('mk', () => adminTeams.makeTeam(id, picked, name.trim() || undefined), 'Team made from solos.').then(() => { setPicked([]); setName(''); })}>
            <Users className="h-4 w-4" /> Make a team of {picked.length}
          </button>
        </div>
      )}
    </div>
  );
}

/** Match day: one card per team, "Check in whole team" for the usual case, a tap per player for the rest,
 *  and a filter for who is still missing. Scanning the QR (button above) does the same. */
function CheckinDesk({ desk, busy, onToggle, onTeam }: { desk: TeamDesk; busy: string | null; onToggle: (pid: string, present: boolean) => void; onTeam: (t: DeskTeam) => void }) {
  const [q, setQ] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const teams = useMemo(() => {
    const s = q.trim().toLowerCase();
    return desk.teams
      .map((t) => ({ t, ms: t.members.filter((m) => m.status === 'active') }))
      .filter(({ t, ms }) => !s || [t.name, ...ms.flatMap((m) => [m.fullName, m.riotId, m.phone ?? ''])].some((v) => v.toLowerCase().includes(s)))
      .filter(({ ms }) => !missingOnly || ms.some((m) => !m.checkedIn));
  }, [desk, q, missingOnly]);
  const present = desk.teams.filter((t) => t.present).length;
  const playersIn = desk.teams.reduce((n, t) => n + t.members.filter((m) => m.status === 'active' && m.checkedIn).length, 0);
  const playersAll = desk.teams.reduce((n, t) => n + t.members.filter((m) => m.status === 'active').length, 0);
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Teams present (3 of 5 in)" value={`${present} / ${desk.teams.length}`} />
        <Stat label="Players checked in" value={`${playersIn} / ${playersAll}`} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" aria-hidden />
          <input className={`${input} w-full pl-9`} placeholder="Name, team, Riot ID or phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search players" />
        </label>
        <button type="button" onClick={() => setMissingOnly((v) => !v)} className={missingOnly ? btnPrimary : btn}>Not in yet</button>
      </div>
      <ul className="mt-3 flex flex-col gap-2.5">
        {teams.map(({ t, ms }) => {
          const inCount = ms.filter((m) => m.checkedIn).length;
          const all = inCount === ms.length;
          return (
            <li key={t.id} className={`rounded-2xl border p-3 ${t.present ? 'border-success/50 bg-success/5' : 'border-border bg-card'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-body font-bold text-text-primary">#{t.number} {t.name} <span className="text-caption font-semibold text-text-secondary">{inCount}/{ms.length} in</span></p>
                <div className="flex gap-2">
                  {t.captain?.phone && !all && (
                    <a className={btn} href={waLink(t.captain.phone, `Hi ${t.captain.name.split(' ')[0]}, check-in is open at XQZ. ${ms.length - inCount} of your players are not checked in yet. Please come to the desk.`)} target="_blank" rel="noopener noreferrer"><WaGlyph /> Captain</a>
                  )}
                  {!all && (
                    <button type="button" className={btnPrimary} disabled={busy === `ct${t.id}`} onClick={() => onTeam(t)}>
                      <Check className="h-4 w-4" /> Check in whole team
                    </button>
                  )}
                </div>
              </div>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {ms.map((m) => (
                  <li key={m.id}>
                    <button type="button" disabled={busy === `c${m.id}`} onClick={() => onToggle(m.id, !m.checkedIn)} aria-pressed={m.checkedIn}
                      className={`min-h-[44px] rounded-xl px-3 text-caption font-bold ${m.checkedIn ? 'bg-success text-white' : 'border border-border bg-surface text-text-primary'}`}>
                      {m.checkedIn ? '✓ ' : ''}{m.fullName.split(' ')[0]}{m.role === 'captain' ? ' (C)' : m.role === 'sub' ? ' (sub)' : ''}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
}

function fromLocalInput(v: string): string | null {
  return v ? `${v}:00+05:30` : null;
}

function DrawDesk({ desk, bracket, busy, onWin, onDraw, onTime, onResult, onClear, onFinished }: {
  desk: TeamDesk; bracket: Bracket | null; busy: string | null;
  onFinished: () => Promise<void>;
  onWin: (m: BracketMatch, side: 'a' | 'b') => Promise<string | null>;
  onDraw: (redo: boolean, early: boolean, slots?: (string | null)[], opts?: { fairSeed?: number; notify?: boolean }) => Promise<string | null>;
  onTime: (mid: string, at: string | null, lobby: 'A' | 'B' | null) => Promise<string | null>;
  onResult: (mid: string, winner: 'a' | 'b', games: { a: number | null; b: number | null }[]) => Promise<string | null>;
  onClear: (mid: string) => Promise<string | null>;
}) {
  const drawn = !!desk.challenge.drawnAt;
  const [sure, setSure] = useState(false);
  const [early, setEarly] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const picked = bracket?.rounds.flatMap((r) => r.matches).find((m) => m.id === pick) ?? null;
  const nos = bracket ? matchNumbers(bracket) : new Map<string, number>();
  const [pend, setPend] = useState<(string | null)[] | undefined>(undefined);
  const draw = async (redo: boolean, ok: boolean, slots?: (string | null)[]) => {
    const code = await onDraw(redo, ok, slots);
    setEarly(code === 'SIGNUPS_OPEN');
    setPend(code === 'SIGNUPS_OPEN' ? slots : undefined);
    if (!code) setSure(false);
    return code;
  };
  return (
    <div className="flex flex-col gap-5">
      <FairDrawPanel id={desk.challenge.id} drawn={drawn} busy={busy === 'draw'}
        onUse={(slots, seed, notify, redo) => onDraw(redo, false, slots, { fairSeed: seed, notify })} />
      <div className="rounded-2xl border border-border bg-card p-4">
        <p className="text-body font-bold text-text-primary">{drawn ? 'Bracket is drawn' : `Draw the bracket (${desk.stats.teamsWithTest} teams)`}</p>
        <p className="text-body-sm text-text-secondary">
          Teams are shuffled into the bracket, or you can arrange who plays whom by hand. Empty spots become byes (that team goes straight to the next round).
          Times use 2 lobbies (A and B) from the first match.
          {desk.challenge.drawSeed != null && <> Seed: <b className="tabular-nums">{desk.challenge.drawSeed}</b>.</>}
        </p>
        {early ? (
          <div className="mt-3 rounded-xl bg-warning/10 p-3">
            <p className="text-body-sm font-semibold text-text-primary">Sign-ups are still open. Drawing now closes them for everyone. Draw anyway?</p>
            <span className="mt-2 flex gap-2">
              <button type="button" className={btnPrimary} disabled={busy === 'draw'} onClick={() => draw(drawn, true, pend)}>Yes, close sign-ups and draw</button>
              <button type="button" className={btn} onClick={() => setEarly(false)}>Not yet</button>
            </span>
          </div>
        ) : !drawn ? (
          <button type="button" className={`${btnPrimary} mt-3`} disabled={busy === 'draw' || desk.stats.teamsWithTest < 2} onClick={() => draw(false, false)}><Shuffle className="h-4 w-4" /> Make the draw</button>
        ) : !sure ? (
          <button type="button" className={`${btn} mt-3`} onClick={() => setSure(true)}>Draw again…</button>
        ) : (
          <span className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-body-sm text-text-secondary">A new draw replaces every match and time. Only before the first result.</span>
            <button type="button" className={btnPrimary} disabled={busy === 'draw'} onClick={() => draw(true, false)}>Yes, new draw</button>
            <button type="button" className={btn} onClick={() => setSure(false)}>No</button>
          </span>
        )}
        {!early && (
          <div className="mt-3">
            <Arranger teams={desk.teams} bracket={bracket} drawn={drawn} busy={busy === 'draw'} onApply={(slots, redo) => draw(redo, false, slots)} />
          </div>
        )}
      </div>

      {bracket?.drawn && (
        <>
          <div className="rounded-2xl border border-border bg-card p-4"><Roster b={bracket} tone="light" /></div>
          <div className="rounded-2xl border border-border bg-surface p-3 md:p-4">
            <p className="mb-3 text-body-sm text-text-secondary">
              <b className="text-text-primary">Tap the team that won.</b> Wrong team? Tap <b className="text-text-primary">Undo</b> on that match.
              The pencil changes the time, lobby or scores.
            </p>
            <TeamBracket b={bracket} tone="light" admin={{
              onWin: (m, side) => { void onWin(m, side); },
              onUndo: (m) => { void onClear(m.id); },
              onEdit: (m) => setPick(m.id),
              busy: busy && (busy.startsWith('s') || busy.startsWith('c')) ? busy.slice(1) : null,
            }} />
          </div>
          <ResultsPanel id={desk.challenge.id} bracket={bracket} onDone={onFinished} />
        </>
      )}

      {picked && (
        <div className="fixed inset-0 z-[300] flex items-end justify-center bg-black/50 md:items-stretch md:justify-end" onClick={() => setPick(null)}>
          <div role="dialog" aria-modal="true" aria-label={`Match ${nos.get(picked.id)}`}
            className="max-h-[88vh] w-full overflow-y-auto rounded-t-2xl border border-border bg-card p-4 pb-8 shadow-2xl md:max-h-none md:w-[460px] md:rounded-none"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-caption font-semibold uppercase tracking-wider text-text-secondary">M{nos.get(picked.id)} · {picked.name}{picked.bestOf > 1 ? ' · best of 3' : ''}</p>
                <p className="mt-1 text-body font-bold text-text-primary">
                  #{picked.a?.number} {picked.a?.name} <span className="font-normal text-text-secondary">vs</span> #{picked.b?.number} {picked.b?.name}
                </p>
              </div>
              <button type="button" className={btn} onClick={() => setPick(null)}>Close</button>
            </div>
            <ul className="mt-3">
              <MatchRow key={`${picked.id}-${picked.winner ?? 'open'}`} m={picked} busy={busy} onTime={onTime}
                onResult={async (mid, w, games) => { if (!(await onResult(mid, w, games))) setPick(null); }} />
            </ul>
            {picked.winner && (
              <div className="mt-3 rounded-xl border border-border p-3">
                <p className="text-body-sm text-text-secondary">Typed the wrong result? Clear it and enter it again. Only possible while the next match has no result.</p>
                <button type="button" className={`${btn} mt-2`} disabled={busy === `c${picked.id}`} onClick={() => onClear(picked.id)}>Clear result</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function MatchRow({ m, busy, onTime, onResult }: {
  m: BracketMatch; busy: string | null;
  onTime: (mid: string, at: string | null, lobby: 'A' | 'B' | null) => void;
  onResult: (mid: string, winner: 'a' | 'b', games: { a: number | null; b: number | null }[]) => void;
}) {
  const [at, setAt] = useState(toLocalInput(m.startsAt));
  const [lobby, setLobby] = useState<string>(m.lobby ?? '');
  const n = m.bestOf > 1 ? 3 : 1;
  const [games, setGames] = useState<{ a: string; b: string }[]>(() =>
    Array.from({ length: n }, (_, i) => ({ a: m.games?.[i]?.a?.toString() ?? '', b: m.games?.[i]?.b?.toString() ?? '' })));
  useEffect(() => { setAt(toLocalInput(m.startsAt)); setLobby(m.lobby ?? ''); }, [m.startsAt, m.lobby]);
  // Walkover: a team didn't turn up in time (rule 13). Tap once to pick, tap again to confirm.
  const [walkover, setWalkover] = useState<'a' | 'b' | null>(null);

  if (m.bye) return <li className="rounded-xl bg-surface px-3 py-2 text-body-sm text-text-secondary">{m.a?.name ?? m.b?.name ?? '—'} · bye</li>;
  const both = m.a && m.b;
  const parsed = games.map((g) => ({ a: g.a === '' ? null : Number(g.a), b: g.b === '' ? null : Number(g.b) }));
  const gameTo = m.gameTo ?? 5; // 5 = Swift Play, 13 = Standard (overtime at 12-12, win by 2)
  // Same rule as the server: gameTo to 0..gameTo-2 (Standard) or less (Swift), or overtime 14-12, 15-13...
  const finished = (g: { a: number | null; b: number | null }) => {
    const a = g.a ?? -1, b = g.b ?? -1;
    if (a < 0 || b < 0) return false;
    const hi = Math.max(a, b), lo = Math.min(a, b);
    if (gameTo < 13) return hi === gameTo && lo < gameTo;
    if (hi === 5 && lo < 5) return true; // both teams agreed to play Swift Play
    if (hi === gameTo) return lo <= gameTo - 2;
    return hi > gameTo && hi - lo === 2 && lo >= gameTo - 1;
  };
  const wonA = parsed.filter((g) => finished(g) && (g.a ?? 0) > (g.b ?? 0)).length;
  const wonB = parsed.filter((g) => finished(g) && (g.b ?? 0) > (g.a ?? 0)).length;
  const need = n === 3 ? 2 : 1;
  const winner: 'a' | 'b' | null = wonA >= need ? 'a' : wonB >= need ? 'b' : null;

  return (
    <li className="rounded-xl border border-border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body-sm font-semibold text-text-primary">
          <span className={m.winner === 'a' ? 'text-success' : ''}>{m.a?.name ?? 'TBD'}</span> <span className="text-text-secondary">vs</span>{' '}
          <span className={m.winner === 'b' ? 'text-success' : ''}>{m.b?.name ?? 'TBD'}</span>
          <span className="ml-2 text-caption font-normal text-text-secondary">best of {m.bestOf}</span>
        </p>
        <span className="flex flex-wrap items-center gap-2">
          <input type="datetime-local" className={input} value={at} onChange={(e) => setAt(e.target.value)} aria-label="Start time (IST)" />
          <select className={input} value={lobby} onChange={(e) => setLobby(e.target.value)} aria-label="Lobby">
            <option value="">–</option><option value="A">A</option><option value="B">B</option>
          </select>
          <button type="button" className={btn} disabled={busy === `t${m.id}`} onClick={() => onTime(m.id, fromLocalInput(at), (lobby || null) as 'A' | 'B' | null)}>Save time</button>
        </span>
      </div>
      {both && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {games.map((g, i) => (
            <span key={i} className="flex items-center gap-1 text-caption text-text-secondary">
              {n > 1 && `G${i + 1}`}
              <input className={`${input} w-14 tabular-nums`} inputMode="numeric" value={g.a} aria-label={`Game ${i + 1} rounds ${m.a?.name}`} onChange={(e) => setGames(games.map((x, j) => (j === i ? { ...x, a: e.target.value.replace(/\D/g, '').slice(0, 2) } : x)))} />
              –
              <input className={`${input} w-14 tabular-nums`} inputMode="numeric" value={g.b} aria-label={`Game ${i + 1} rounds ${m.b?.name}`} onChange={(e) => setGames(games.map((x, j) => (j === i ? { ...x, b: e.target.value.replace(/\D/g, '').slice(0, 2) } : x)))} />
            </span>
          ))}
          <button type="button" className={btnPrimary} disabled={!winner || busy === `s${m.id}`}
            onClick={() => winner && onResult(m.id, winner, parsed.filter((g) => g.a !== null || g.b !== null))}>
            {winner ? `Save: ${winner === 'a' ? m.a?.name : m.b?.name} wins` : gameTo >= 13 ? 'Enter round scores (first to 13, win by 2 after 12–12)' : `Enter round scores (first to ${gameTo})`}
          </button>
        </div>
      )}
      {both && !m.winner && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-caption text-text-secondary">
          <span>Team didn’t show?</span>
          {(['a', 'b'] as const).map((side) => {
            const name = side === 'a' ? m.a?.name : m.b?.name;
            const armed = walkover === side;
            return (
              <button key={side} type="button" className={armed ? btnPrimary : btn} disabled={busy === `s${m.id}`}
                onClick={() => {
                  if (!armed) return setWalkover(side);
                  setWalkover(null);
                  onResult(m.id, side, []);
                }}>
                {armed ? `Tap again: ${name} wins by walkover` : `Walkover to ${name}`}
              </button>
            );
          })}
          {walkover && <button type="button" className={btn} onClick={() => setWalkover(null)}>Cancel</button>}
        </div>
      )}
    </li>
  );
}
