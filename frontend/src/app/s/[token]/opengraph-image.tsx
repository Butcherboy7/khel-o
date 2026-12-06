import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { getGta6Offer, offerWhen } from '@/lib/api/gta6Offers';

// The banner under a shared slot link: the café, the game, the day and the time of THIS slot.
export const alt = 'A slot is free on KHEL-O';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

async function logo(): Promise<string | null> {
  try {
    const buf = await readFile(join(process.cwd(), 'public/brand/khelo-logo-128.png'));
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export default async function Image({ params }: { params: { token: string } | Promise<{ token: string }> }) {
  const { token } = await params;
  const src = await logo();
  const ink = '#17181C';
  let cafe = 'A gaming café';
  let when = 'First to pay gets it';
  let game = 'SLOT';
  let what = '';
  let price = '';
  try {
    const o = (await getGta6Offer(token)).offer;
    cafe = o.cafe?.name ?? cafe;
    when = offerWhen(o);
    game = o.game === 'gta6' ? 'GTA 6' : 'GAMING';
    what = o.consoleLabel || o.tier?.name || '';
    price = o.price != null ? `₹${Math.round(o.price)}` : '';
  } catch {
    /* an unknown link still gets a clean card */
  }
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
          padding: '56px 64px', backgroundColor: '#F1EFEA', color: ink,
          backgroundImage: 'linear-gradient(rgba(23,24,28,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(23,24,28,0.05) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            {src && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={src} width={72} height={72} style={{ borderRadius: 16, border: `3px solid ${ink}` }} alt="" />
            )}
            <div style={{ display: 'flex', fontSize: 40, fontWeight: 700 }}>KHEL-O</div>
          </div>
          <div style={{ display: 'flex', background: ink, color: '#F1EFEA', padding: '10px 18px', fontSize: 22, fontWeight: 700, letterSpacing: 4 }}>
            {game} SLOT · CONFIRMED FREE
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 28, fontWeight: 700, letterSpacing: 3, color: '#D0463C' }}>THE CAFÉ SAID YES</div>
          <div style={{ display: 'flex', marginTop: 10, fontSize: cafe.length > 22 ? 72 : 92, fontWeight: 800, lineHeight: 1.02, letterSpacing: -2 }}>{cafe}</div>
          <div style={{ display: 'flex', marginTop: 22, fontSize: 48, fontWeight: 700 }}>{when}</div>
          {what ? <div style={{ display: 'flex', marginTop: 8, fontSize: 30, fontWeight: 600, color: '#5B5E68' }}>{what}</div> : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', fontSize: 30, fontWeight: 600 }}>First to pay gets it{price ? ` · ${price}` : ''}</div>
          <div style={{ display: 'flex', background: '#D0463C', color: '#fff', padding: '14px 28px', fontSize: 30, fontWeight: 800, borderRadius: 14 }}>Book it now</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
