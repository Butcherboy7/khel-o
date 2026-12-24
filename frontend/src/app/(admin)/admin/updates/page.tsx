import { PriceUpdates } from '@/components/admin/PriceUpdates';

export default function UpdatesPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-5 pb-12">
      <div>
        <h1 className="font-heading text-h2 text-text-primary lg:text-h1">Updates</h1>
        <p className="text-body text-text-secondary">Ask owners if their timings or prices changed, then update them here.</p>
      </div>
      <PriceUpdates />
    </div>
  );
}
