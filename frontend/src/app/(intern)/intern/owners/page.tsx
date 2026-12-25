import { OwnerJobs } from '@/components/acquisition/OwnerJobs';

export default function OwnersPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-h1 text-text-primary">Owners</h1>
        <p className="text-body text-text-secondary">Tap a café to see what they gave and what is missing. The green button asks them, with the list already typed.</p>
      </div>
      <OwnerJobs />
    </div>
  );
}
