import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

/** The banner WhatsApp, LinkedIn and others show under a khel-o.com/careers link. */
export const hiringSize = { width: 1200, height: 630 };

async function logo(): Promise<string | null> {
  try {
    const buf = await readFile(join(process.cwd(), 'public/brand/khelo-logo-128.png'));
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

interface Card { kicker: string; title: string; chips: string[]; line: string; cta: string }

export async function hiringCard({ kicker, title, chips, line, cta }: Card) {
  const src = await logo();
  const ink = '#17181C';
  const red = '#D0463C';
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
          padding: '52px 64px', backgroundColor: '#F1EFEA', color: ink,
          backgroundImage: 'linear-gradient(rgba(23,24,28,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(23,24,28,0.05) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            {src && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={src} width={68} height={68} style={{ borderRadius: 16, border: `3px solid ${ink}` }} alt="" />
            )}
            <div style={{ display: 'flex', fontSize: 38, fontWeight: 700 }}>KHEL-O</div>
          </div>
          <div style={{ display: 'flex', background: red, color: '#fff', padding: '10px 20px', fontSize: 22, fontWeight: 800, letterSpacing: 4 }}>
            WE&apos;RE HIRING
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 26, fontWeight: 700, letterSpacing: 3, color: red }}>{kicker}</div>
          <div style={{ display: 'flex', marginTop: 10, fontSize: 84, fontWeight: 800, lineHeight: 1.02, letterSpacing: -2.5, maxWidth: 1060 }}>{title}</div>
          <div style={{ display: 'flex', gap: 14, marginTop: 28 }}>
            {chips.map((c) => (
              <div key={c} style={{ display: 'flex', border: `3px solid ${ink}`, background: '#fff', borderRadius: 999, padding: '8px 22px', fontSize: 28, fontWeight: 700 }}>{c}</div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', fontSize: 28, fontWeight: 600, maxWidth: 760 }}>{line}</div>
          <div style={{ display: 'flex', background: ink, color: '#fff', padding: '14px 28px', fontSize: 30, fontWeight: 800, borderRadius: 14 }}>{cta}</div>
        </div>
      </div>
    ),
    { ...hiringSize },
  );
}
