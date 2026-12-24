import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { festivePhase } from '@/lib/festive';

// iPhones take the home screen icon from here, not from the manifest, and copy it once when KHEL-O is added.
// Read per request, so the Santa hat comes on by itself and goes back after 3 January.
export const dynamic = 'force-dynamic';

export async function GET() {
  const file = await readFile(path.join(process.cwd(), 'public', 'icons', festivePhase() ? 'xmas' : '', 'icon-192x192.png'));
  return new Response(new Uint8Array(file), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' } });
}
