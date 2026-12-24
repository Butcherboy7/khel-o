import { FestiveGuide, festiveMetadata } from '@/components/seo/FestiveGuide';

// Prices, late cafés and the year are read on every request.
export const dynamic = 'force-dynamic';

export const generateMetadata = () => festiveMetadata('new-year');

export default function NewYearInHyderabadPage() {
  return <FestiveGuide kind="new-year" />;
}
