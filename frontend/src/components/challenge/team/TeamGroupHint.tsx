'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, MessageCircle, X } from 'lucide-react';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import type { Member } from '@/lib/api/teamChallenges';
import { useSheetHabits } from '@/hooks/useDismiss';

const KEY = (id: string) => `khelo-group-hint-${id}`;
const digits = (p?: string) => (p ?? '').replace(/\D/g, '');

/**
 * For a team KHEL-O put together from solo players: the teammates, with a WhatsApp tap each, and a small pop-up the first time
 * asking them to make a WhatsApp group so they can plan together. Numbers are shown only to people on this team.
 */
export function TeamGroupHint({ teamId, teamName, members, meId, alwaysShow = false }: { teamId: string; teamName: string; members: Member[]; meId: string | undefined; alwaysShow?: boolean }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    try { if (alwaysShow || !localStorage.getItem(KEY(teamId))) setOpen(true); } catch { setOpen(true); }
  }, [teamId, alwaysShow]);
  const close = () => {
    setOpen(false);
    try { if (!alwaysShow) localStorage.setItem(KEY(teamId), '1'); } catch { /* fine */ }
  };
  const panel = useRef<HTMLDivElement>(null);
  useSheetHabits(panel, open, close);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const myName = members.find((m) => m.id === meId)?.fullName?.trim() ?? '';
  const intro = (m: Member) =>
    `Hi ${m.fullName.trim().split(/\s+/)[0]}, ${myName ? `I am ${myName}` : 'I am your teammate'} from ${teamName}. You and I are on the same team for the KHEL-O Valorant 5v5 at XQZ. Let's create a WhatsApp group for our team for this challenge so we can plan together.`;
  const others = members.filter((m) => m.role !== 'sub' && m.id !== meId && digits(m.phone));
  if (!others.length) return null;
  const copy = () => {
    const text = others.map((m) => `${m.fullName}: +91${digits(m.phone).slice(-10)}`).join('\n');
    navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => undefined);
  };
  const row = (m: Member) => (
    <li key={m.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#102418] px-3 py-2.5">
      <span className="min-w-0 text-[15px]"><b className="break-words">{m.fullName}</b> <span className="text-[#A9D9BA]">· {m.rank ?? 'Unrated'}</span><span className="block text-[15px] font-semibold tabular-nums text-[#E9FBEF]">+91 {digits(m.phone).slice(-10)}</span><span className="block break-all text-[13px] text-[#A9D9BA]">{m.riotId}</span></span>
      <a href={`https://wa.me/91${digits(m.phone).slice(-10)}?text=${encodeURIComponent(intro(m))}`} target="_blank" rel="noopener noreferrer" aria-label={`Message ${m.fullName} on WhatsApp`}
        className="inline-flex min-h-[44px] flex-shrink-0 items-center gap-1.5 rounded-xl bg-[#25D366] px-3 text-[14px] font-bold text-[#06210F]">
        <MessageCircle className="h-4 w-4" aria-hidden /> Say hi
      </a>
    </li>
  );
  return (
    <>
      <section className="rounded-3xl border border-[#25D366]/40 bg-[#0F1E15] p-5" aria-label="Your teammates">
        <h2 className="flex items-center gap-2 text-[20px] font-bold"><WhatsAppIcon className="h-6 w-6" /> Talk to your team</h2>
        <p className="mt-1 text-[14.5px] text-[#B8E8C8]">Make a WhatsApp group with your team so you can plan together before Saturday. The highest ranked player is your captain. Only your team can see these numbers.</p>
        <ul className="mt-3 flex flex-col gap-2">{others.map(row)}</ul>
        <button type="button" onClick={copy} className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#25D366]/40 text-[14.5px] font-semibold">
          {copied ? <Check className="h-4 w-4 text-[#25D366]" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy all numbers'}
        </button>
      </section>
      {open && (
        <div className="fixed inset-0 z-[300] flex items-end justify-center bg-black/65 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Make a WhatsApp group" onClick={close}>
          <div ref={panel} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-3xl bg-[#14201A] p-5 text-[#F4F1EC] ring-1 ring-[#25D366]/40">
            <div className="flex items-start justify-between gap-3">
              <p className="flex items-center gap-2 text-[20px] font-bold leading-tight"><WhatsAppIcon className="h-6 w-6 flex-shrink-0" /> Make a WhatsApp group</p>
              <button type="button" onClick={close} aria-label="Close" className="-mr-2 -mt-1 flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"><X className="h-5 w-5" /></button>
            </div>
            <p className="mt-2 text-[15px] leading-snug text-[#D7EFE0]">
              You are in <b>{teamName}</b>. The highest ranked player is your captain. Please make a WhatsApp group with your teammates (their numbers are below) so you can talk and plan.
            </p>
            <ul className="mt-3 flex flex-col gap-2">{others.map(row)}</ul>
            <button type="button" onClick={close} className="mt-4 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-[#25D366] text-[16px] font-bold text-[#06210F]">Got it</button>
          </div>
        </div>
      )}
    </>
  );
}
