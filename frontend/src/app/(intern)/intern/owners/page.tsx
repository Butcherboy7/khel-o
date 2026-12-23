import { OwnerJobs } from '@/components/acquisition/OwnerJobs';

export default function OwnersPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-h1 text-text-primary">Message owners</h1>
        <p className="text-body text-text-secondary">Tap the green button. WhatsApp opens with the message already written, you only tap send.</p>
      </div>
      <OwnerJobs />
    </div>
  );
}
