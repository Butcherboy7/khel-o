import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

// The card shown when the Champions page is shared (WhatsApp, Instagram, Google).
export const alt = 'Team NHK, Valorant 5v5 champions at XQZ, Hyderabad';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

async function photo(): Promise<string | null> {
  try {
    const buf = await readFile(join(process.cwd(), 'public/challenges/valorant-5v5-xqz/champions.jpg'));
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export default async function Image() {
  const src = await photo();
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', backgroundColor: '#18191E', color: '#F4F1EC' }}>
        {src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} width={1200} height={630} alt="" style={{ position: 'absolute', inset: 0, width: 1200, height: 630, objectFit: 'cover', opacity: 0.55 }} />
        )}
        <div style={{ position: 'absolute', inset: 0, display: 'flex', background: 'linear-gradient(90deg, rgba(24,25,30,0.96) 0%, rgba(24,25,30,0.6) 55%, rgba(24,25,30,0.1) 100%)' }} />
        <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6, padding: '0 72px' }}>
          <div style={{ display: 'flex', fontSize: 24, fontWeight: 700, letterSpacing: 6, color: '#F2C94C' }}>VALORANT 5V5 · XQZ · 5 DEC 2026</div>
          <div style={{ display: 'flex', fontSize: 84, fontWeight: 900, letterSpacing: 4, color: '#D0463C' }}>CHAMPIONS</div>
          <div style={{ display: 'flex', fontSize: 168, fontWeight: 900, lineHeight: 1, color: '#FFFFFF' }}>TEAM NHK</div>
          <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: 'rgba(244,241,236,0.8)', marginTop: 10 }}>Runners-up: Code Esports</div>
          <div style={{ display: 'flex', fontSize: 28, fontWeight: 800, marginTop: 18 }}>KHEL-O</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
