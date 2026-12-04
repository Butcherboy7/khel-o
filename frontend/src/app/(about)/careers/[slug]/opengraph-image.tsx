// The OG image font has no ₹ glyph, so the stipend is written as Rs.
import { ROLES, getRole } from '@/lib/careers';
import { hiringCard, hiringSize } from '@/lib/og/hiringCard';

export const alt = 'KHEL-O is hiring';
export const size = hiringSize;
export const contentType = 'image/png';

export function generateStaticParams() {
  return ROLES.map((r) => ({ slug: r.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const role = getRole((await params).slug);
  if (!role) {
    return hiringCard({ kicker: 'CAREERS AT KHEL-O', title: 'Join the KHEL-O team', chips: ['Remote', 'Paid'], line: 'Help gamers find their next gaming café.', cta: 'See roles' });
  }
  return hiringCard({
    kicker: role.type.toUpperCase(),
    title: role.title,
    chips: [role.stipend.replace(' per month', ' / month').replace('₹', 'Rs '), role.location.split(' (')[0], 'English + Hindi'],
    line: 'Like BookMyShow for gaming cafés. Bring cafés onto KHEL-O.',
    cta: 'Apply now',
  });
}
