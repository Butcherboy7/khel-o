import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

// The preview WhatsApp shows when the review link is shared. For the Valorant 5v5 it is the
// champions' own photo, so the message looks like it came from the day, not from a website.
export const alt = 'Rate the Valorant 5v5 at XQZ on KHEL-O';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 3600;

async function data(rel: string, mime: string): Promise<string | null> {
  try {
    const buf = await readFile(join(process.cwd(), 'public', rel));
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export default async function Image({ params }: { params: { slug: string } | Promise<{ slug: string }> }) {
  const { slug } = await params;
  const isEvent = slug === 'valorant-5v5-xqz';
  const photo = isEvent ? await data('challenges/valorant-5v5-xqz/champions.jpg', 'image/jpeg') : null;
  const logo = await data('brand/khelo-logo-128.png', 'image/png');
  const title = isEvent ? 'How was the Valorant 5v5?' : 'How was your session?';
  const sub = isEvent ? 'Rate the tournament and XQZ in 20 seconds' : 'Rate it in 20 seconds';

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#17181C', color: '#fff', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 48, width: 560, height: 630, background: '#17181C' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo && <img src={logo} alt="" width={52} height={52} style={{ borderRadius: 13 }} />}
            <div style={{ display: 'flex', fontSize: 32, fontWeight: 800, letterSpacing: 1 }}>KHEL-O</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', fontSize: 22, fontWeight: 800, letterSpacing: 3, color: '#F2C94C' }}>{isEvent ? 'VALORANT 5V5 · XQZ · 5 DEC' : 'YOUR REVIEW'}</div>
            <div style={{ display: 'flex', fontSize: 70, fontWeight: 900, lineHeight: 1.02 }}>{title}</div>
            <div style={{ display: 'flex', fontSize: 30, color: 'rgba(255,255,255,0.85)', lineHeight: 1.25 }}>{sub}</div>
            <div style={{ display: 'flex', gap: 10 }}>
              {[0, 1, 2, 3, 4].map((i) => (
                <svg key={i} width="52" height="52" viewBox="0 0 24 24"><path fill="#F2C94C" d="M12 2l2.9 6.9 7.4.6-5.6 4.8 1.7 7.2L12 17.8 5.6 21.5l1.7-7.2L1.7 9.5l7.4-.6z" /></svg>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', fontSize: 24, color: 'rgba(255,255,255,0.7)' }}>Tap to rate · khel-o.com</div>
        </div>
        <div style={{ display: 'flex', width: 640, height: 630 }}>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="" width={640} height={630} style={{ width: 640, height: 630, objectFit: 'cover', objectPosition: '60% 50%' }} />
          ) : (
            <div style={{ display: 'flex', width: 640, height: 630, background: '#D0463C' }} />
          )}
        </div>
      </div>
    ),
    { ...size },
  );
}
