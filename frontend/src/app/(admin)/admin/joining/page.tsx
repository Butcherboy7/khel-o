import { CafesJoining } from '@/components/admin/CafesJoining';

export default function CafesJoiningPage() {
  return (
    <div className="flex flex-col gap-5 pb-12">
      <div>
        <h1 className="font-heading text-h2 text-text-primary lg:text-h1">Cafés joining</h1>
        <p className="hidden text-body text-text-secondary lg:block">Every café on its way to KHEL-O, and the next step for each.</p>
      </div>
      <CafesJoining />
    </div>
  );
}
