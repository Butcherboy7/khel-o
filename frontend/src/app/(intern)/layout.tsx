import type { ReactNode } from 'react';
import { AuthGuard } from '@/components/layout/AuthGuard';
import { InternShell } from '@/components/layout/InternShell';

/** Intern desk. Interns, and admins looking over their shoulder. */
export default function InternLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard allowedRoles={['intern', 'admin']}>
      <InternShell>{children}</InternShell>
    </AuthGuard>
  );
}
