import type { Metadata } from 'next';
import Link from 'next/link';
import { getGta6Offer, offerWhen } from '@/lib/api/gta6Offers';
import { SlotRedirect } from './SlotRedirect';

// Short share link khel-o.com/s/<token>: a real page (not a redirect) so WhatsApp's preview shows this slot's own
// banner (café, game, day and time), then it sends the player on to the normal checkout with the slot chosen.
type P = Promise<{ token: string }>;

async function load(p: P) {
  const { token } = await p;
  try {
    return { token, offer: (await getGta6Offer(token)).offer };
  } catch {
    return { token, offer: null };
  }
}

export async function generateMetadata({ params }: { params: P }): Promise<Metadata> {
  const { token, offer } = await load(params);
  const game = offer?.game === 'gta6' ? 'GTA 6 slot' : 'gaming slot';
  const title = offer ? `${offer.cafe?.name ?? 'A café'}: ${game} is free` : 'A gaming slot is free for you';
  const description = offer ? `${offerWhen(offer)}. First to pay gets it.` : 'First to pay gets it.';
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, url: `https://khel-o.com/s/${token}` },
  };
}

export default async function SlotLinkPage({ params }: { params: P }) {
  const { offer } = await load(params);
  const token = (await params).token;
  if (!offer) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
        <h1 className="text-2xl font-extrabold">This link isn&apos;t valid</h1>
        <Link href="/" className="text-primary underline">Go to KHEL-O</Link>
      </main>
    );
  }
  const q = new URLSearchParams({
    cafeId: offer.cafe?.id ?? '', tierId: offer.tier?.id ?? '', date: offer.date, time: offer.startTime, dayOffset: '0',
    duration: String(offer.hours), seats: String(offer.seats), offer: token,
  });
  const target = `/bookings/new?${q.toString()}`;
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D0463C]">{offer.game === 'gta6' ? 'GTA 6 slot' : 'Slot'} · {offer.cafe?.name}</p>
      <h1 className="text-3xl font-extrabold leading-tight">{offerWhen(offer)}</h1>
      <p className="text-muted-foreground">Confirmed free by the café. First to pay gets it.</p>
      <a href={target} className="w-full rounded-2xl bg-[#D0463C] px-6 py-4 text-lg font-bold text-white">Book this slot</a>
      <SlotRedirect to={target} />
    </main>
  );
}
