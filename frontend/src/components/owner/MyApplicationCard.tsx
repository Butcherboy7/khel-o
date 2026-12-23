'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Store } from 'lucide-react';
import { Button, Card, CardContent } from '@/components/ui';
import { rememberOwnerApplied } from '@/components/owner/OwnerFixStrip';
import { getMyApplication, type MyApplication } from '@/lib/api/ownerForm';

/** Profile: "Own a gaming café?", or where the person's application stands. */
export function MyApplicationCard() {
  const [mine, setMine] = useState<MyApplication | null>(null);
  useEffect(() => { getMyApplication().then((m) => { if (m) rememberOwnerApplied(); setMine(m); }).catch(() => setMine(null)); }, []);
  const title = mine ? mine.cafeName : 'Own a Gaming Café?';
  const line = mine ? `${mine.label}${mine.fixCount > 0 ? ` · ${mine.fixCount} to fix` : ''}` : 'List your venue on KHEL-O to automate station bookings.';
  const href = mine?.url ?? '/list-your-cafe';
  const cta = !mine ? 'List my café' : mine.state === 'changes_requested' ? 'Fix it' : mine.state === 'none' ? 'Continue' : 'Open';
  return (
    <Card elevation="resting" className="border border-primary/20 bg-gradient-to-r from-primary/10 via-card to-accent/10">
      <CardContent className="flex flex-col items-center justify-between gap-3 p-4 sm:flex-row">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-card"><Store className="h-5 w-5" /></div>
          <div>
            <h3 className="font-heading text-h4 text-text-primary">{title}</h3>
            <p className="text-caption text-text-secondary">{line}</p>
          </div>
        </div>
        <Link href={href} className="w-full flex-shrink-0 sm:w-auto">
          <Button variant="primary" size="sm" className="w-full gap-1.5"><span>{cta}</span><ChevronRight className="h-4 w-4" /></Button>
        </Link>
      </CardContent>
    </Card>
  );
}
