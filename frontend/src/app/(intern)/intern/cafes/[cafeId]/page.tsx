'use client';

import { use } from 'react';
import { WorkspaceView } from '@/components/acquisition/WorkspaceView';

export default function CafeWorkspace({ params }: { params: Promise<{ cafeId: string }> }) {
  const { cafeId } = use(params);
  return <WorkspaceView cafeId={cafeId} />;
}
