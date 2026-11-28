import { Gta6InfoPage, gta6InfoMetadata } from '@/components/gta6/Gta6InfoPage';

// Live café list on every request.
export const dynamic = 'force-dynamic';

export const generateMetadata = () => gta6InfoMetadata('ps5');

export default function Page() {
  return <Gta6InfoPage slug="ps5" />;
}
