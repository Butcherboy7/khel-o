import manifest from '@/lib/appManifest.json';
import { festivePhase } from '@/lib/festive';

// Read per request, so the Santa-hat app icon comes on by itself and goes back after 3 January.
export const dynamic = 'force-dynamic';

export function GET() {
  const body = JSON.stringify(manifest);
  return new Response(festivePhase() ? body.replaceAll('/icons/icon-', '/icons/xmas/icon-') : body, {
    headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' },
  });
}
