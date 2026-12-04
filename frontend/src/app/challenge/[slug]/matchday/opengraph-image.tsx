import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

// The preview when the match day guide is shared on WhatsApp.
export const alt = 'Match day guide: check-in at 11 AM, be on time';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 3600;

export default async function Image() {
  let mark: string | null = null;
  try {
    mark = `data:image/png;base64,${(await readFile(join(process.cwd(), 'public/brand/khelo-logo-128.png'))).toString('base64')}`;
  } catch { /* no logo */ }
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 60, background: 'linear-gradient(135deg,#0A0809 0%,#1B0E10 60%,#3A1214 100%)', color: '#F4F1EC' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {mark && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mark} width={64} height={64} alt="" />
          )}
          <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: 4 }}>KHEL-O × XQZ</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 34, fontWeight: 800, color: '#E8675D', letterSpacing: 3 }}>MATCH DAY GUIDE · SAT 5 DEC</div>
          <div style={{ fontSize: 112, fontWeight: 900, lineHeight: 0.95, marginTop: 10 }}>CHECK-IN 11 AM</div>
          <div style={{ fontSize: 42, fontWeight: 700, color: '#FFB4AC', marginTop: 20 }}>Be on time. A late team loses by walkover.</div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 32, fontWeight: 700, color: '#F2C94C' }}>
          <div>XQZ Gaming Cafe, Gachibowli</div>
          <div>Map · What to bring · Format</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
