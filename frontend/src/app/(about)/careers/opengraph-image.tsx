import { ROLES } from '@/lib/careers';
import { hiringCard, hiringSize } from '@/lib/og/hiringCard';

export const alt = 'Careers and internships at KHEL-O';
export const size = hiringSize;
export const contentType = 'image/png';

export default async function Image() {
  const first = ROLES[0];
  return hiringCard({
    kicker: 'INTERNSHIPS AT KHEL-O',
    title: ROLES.length === 1 ? first.title : 'Internships at KHEL-O',
    chips: [first.stipend.replace(' per month', ' / month').replace('₹', 'Rs '), 'Remote', 'Work with the founders'],
    line: 'KHEL-O is BookMyShow for gaming cafés. Join us.',
    cta: 'Apply now',
  });
}
