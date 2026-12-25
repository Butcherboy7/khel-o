import type { Metadata } from 'next';
import { PageTop } from '@/components/layout/PageTop';

// Short link khel-o.com/r/xqz for the thank-you ask after the Valorant 5v5 day.
// A real page (not a redirect) so WhatsApp's link preview shows its own banner.
const CAFE_PATH = '/cafe/xqz-hyderabad-gachibowli';
const TARGET = '/r/valorant-5v5-xqz?utm_source=whatsapp&utm_medium=review&utm_campaign=valorant-5v5-reviews';

export const metadata: Metadata = {
  title: 'How was XQZ? Leave us a 5-star review',
  description: 'Thank you for coming. If you had a good time at XQZ Gaming Cafe, a 5-star review and one line means the world to a small team.',
  robots: { index: false, follow: true },
  openGraph: {
    title: 'How was XQZ? Leave us a 5-star review',
    description: 'Thank you for coming. A 5-star review and one line means the world to us.',
    url: 'https://khel-o.com/r/xqz',
  },
  alternates: { canonical: CAFE_PATH },
};

function Star({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#F5B301" d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.7 7-6.3-3.8-6.3 3.8 1.7-7L2 9.2l7.1-.6z" />
    </svg>
  );
}

export default function RateXqzPage() {
  return (
    <>
    <PageTop />
    <main className="mx-auto flex min-h-[80vh] max-w-md flex-col items-center justify-center gap-5 px-4 py-10 text-center">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D0463C]">Valorant 5v5 · XQZ Gaming Cafe</p>
      <h1 className="text-4xl font-extrabold leading-tight">How was XQZ?</h1>
      <div className="flex gap-1.5">{[0, 1, 2, 3, 4].map((i) => <Star key={i} />)}</div>
      <p className="text-base text-muted-foreground">
        You showed up, you played your heart out, and you made the day special. If you had fun, would you leave a 5-star review for XQZ and tell the next gamer what it was like? It takes 30 seconds and it helps the café and our community grow.
      </p>
      <a
        href={TARGET}
        className="press w-full rounded-2xl bg-[#D0463C] px-6 py-4 text-lg font-bold text-white shadow-lg"
      >
        Leave a 5-star review ★
      </a>
      <p className="text-xs text-muted-foreground">You will need a KHEL-O account. Signing up is free.</p>
    </main>
    </>
  );
}
