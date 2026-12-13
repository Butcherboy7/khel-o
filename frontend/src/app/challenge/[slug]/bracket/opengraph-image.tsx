import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { getChallenge } from '@/lib/api/challenges';
import { teamChallengeConfig } from '@/challenges';

// The preview when the bracket link is shared on WhatsApp / Instagram: a banner that says the bracket is live.
export const alt = 'The bracket is live';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 300;

async function logo(): Promise<string | null> {
  try {
    const buf = await readFile(join(process.cwd(), 'public/brand/khelo-logo-128.png'));
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export default async function Image({ params }: { params: { slug: string } | Promise<{ slug: string }> }) {
  const { slug } = await params;
  const when = teamChallengeConfig(slug)?.edition.dateShort ?? 'Sat 5 Dec';
  let finished = false;
  let title = 'VALORANT 5V5 CHALLENGE';
  try {
    const ch = await getChallenge(slug);
    finished = ch.status === 'finished';
    title = ch.title.replace(/^KHELO\s+/i, '').toUpperCase();
  } catch { /* keep the defaults */ }
  const mark = await logo();
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 64, background: 'linear-gradient(135deg,#0A0809 0%,#1B0E10 60%,#3A1214 100%)', color: '#F4F1EC' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {mark && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mark} width={64} height={64} alt="" />
          )}
          <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: 4 }}>KHEL-O × XQZ</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 34, fontWeight: 800, color: '#E8675D', letterSpacing: 3 }}>
            <div style={{ width: 22, height: 22, borderRadius: 11, background: '#FF4A4A' }} />
            {finished ? 'THE RESULTS' : 'LIVE NOW'}
          </div>
          <div style={{ fontSize: 118, fontWeight: 900, lineHeight: 0.95, marginTop: 10 }}>{finished ? 'SEE HOW IT ENDED' : 'THE BRACKET IS LIVE'}</div>
          <div style={{ fontSize: 38, fontWeight: 700, color: '#DCD7E0', marginTop: 22 }}>{title}</div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 34, fontWeight: 700, color: '#F2C94C' }}>
          <div>{when} · XQZ Gachibowli</div>
          <div>Every match and its time</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
