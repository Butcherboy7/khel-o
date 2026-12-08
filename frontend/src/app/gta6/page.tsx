import type { Metadata } from 'next';
import { Gta6SearchPage } from '@/components/gta6/Gta6SearchPage';
import { getGta6Cafes } from '@/lib/gta6Live';

export async function generateMetadata(): Promise<Metadata> {
  const cafes = await getGta6Cafes();
  const min = cafes.length ? Math.min(...cafes.map((c) => c.price)) : null;
  const title = min != null ? `GTA 6 Gaming Cafe Near Me: Play from ₹${min}/hr, Book a PS5` : 'GTA 6 Gaming Cafe Near Me: Book a PS5 Slot';
  const description = `${min != null ? `Playing GTA 6 from ₹${min} per hour.` : 'GTA 6 is out on PS5 and Xbox.'} No console? Find a GTA 6 gaming cafe or gaming zone near you: see live cafes, prices and hours, reserve in a minute on KHEL-O and walk in with a QR pass.`;
  return {
    title: { absolute: `${title} | KHEL-O` },
    description,
    alternates: { canonical: '/gta6', languages: { 'en-IN': '/gta6' } },
    openGraph: { title, description, url: '/gta6', type: 'website', locale: 'en_IN', images: [{ url: '/og/gta6-lowest.jpg', width: 1200, height: 630, alt: 'GTA 6, made affordable. Lowest in Hyderabad from ₹119/hr' }] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og/gta6-lowest.jpg'] },
  };
}

// GTA 6 is out: while cafés take bookings, this page is the KHEL-O home screen
// with the GTA 6 cafés on top (Book goes straight to the café). Campaign tags
// stay in the address bar, so ad tracking still works. Before any café is
// live, the launch-list page below shows instead.
export const dynamic = 'force-dynamic';

export default async function Gta6Page() {
  const cafes = await getGta6Cafes();
  const min = cafes.length ? Math.min(...cafes.map((c) => c.price)) : null;
  const cities = Array.from(new Set(cafes.map((c) => c.city)));
  return (
    <Gta6SearchPage
      path="/gta6"
      cafes={cafes}
      h1={min != null ? `GTA 6 gaming cafe near me: play from ₹${min}/hr` : 'GTA 6 gaming cafe near me'}
      line={min != null ? `PS5 cafés from ₹${min}/hr. Book in a minute, walk in with a QR pass.` : 'Book a PS5 at a gaming café and walk in with a QR pass.'}
      crumb="GTA 6"
      answerTitle="Where to play GTA 6 without a console"
      answer={[
        `GTA 6 came out on 19 November 2026 on PS5 and Xbox, not PC. KHEL-O lists PS5 gaming cafés with GTA 6${cities.length ? ` in ${cities.join(', ')}` : ''}: pick one, choose a time, pay online and show your QR pass at the desk.`,
        'Your city not on the list? Tap "Your city not listed?" and message us. We bring a café near you on KHEL-O.',
      ]}
      faq={[
        { question: 'Where can I play GTA 6 without a PS5?', answer: `At a PS5 gaming café.${min != null ? ` KHEL-O cafés with GTA 6 start from ₹${min} an hour.` : ''}` },
        { question: 'When did GTA 6 come out?', answer: 'GTA 6 released on 19 November 2026 on PS5 and Xbox Series X|S.' },
        { question: 'Can I play GTA 6 free?', answer: 'You can earn free play time: join the KHEL-O WhatsApp community and play in our next tournament. Players who take part get free GTA 6 time.' },
      ]}
      source="gta6"
    />
  );
}
