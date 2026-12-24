import { useId } from 'react';
import type { FestivePhase } from '@/lib/festive';

/**
 * The KHEL-O joystick of the booking-confirmed moment, drawn with smooth shapes (the founder's pick over the earlier
 * pixel art). Wears a tilted Santa hat with snow for Christmas and a party hat for New Year. Motion: globals.css kj-*.
 */
const INK = '#1B1C22';
const RED = '#D5483D';
const DEEP = '#A93229';
const CREAM = '#FBF6EA';
const BULBS = ['#FF6A5C', '#FFC83D', '#3FD07E', '#6FB1F2'];
const BASE = 'M9.4 21.2H26.6Q28.9 21.2 30 23.2L33.1 28.6Q34 30.2 34 32V34.6Q34 37.8 30.8 37.8H5.2Q2 37.8 2 34.6V32Q2 30.2 2.9 28.6L6 23.2Q7.1 21.2 9.4 21.2Z';
const CONE = 'M-4.3 .5L-.55-10.6Q0-11.6 .55-10.6L4.3 .5Q0-1.1-4.3 .5Z';
const SPARKS: [number, number, number][] = [[9.4, 42.6, 0], [26.9, 41.8, 0.09]];

/** A soft four-pointed star centred on x, y. */
export const starPath = (x: number, y: number, r: number) => {
  const q = r * 0.16;
  return `M${x} ${y - r}Q${x + q} ${y - q} ${x + r} ${y}Q${x + q} ${y + q} ${x} ${y + r}Q${x - q} ${y + q} ${x - r} ${y}Q${x - q} ${y - q} ${x} ${y - r}Z`;
};

/** Both hats are drawn around the middle of their brim, then tilted onto the ball. */
function SantaHat({ fill }: { fill: string }) {
  return (
    <g transform="translate(16.7 2.1) rotate(-15)" stroke={INK} strokeWidth=".9" strokeLinejoin="round" strokeLinecap="round">
      <path d="M-5.6-.6C-5.2-6.2-1.4-9.6 3-9.2C7.4-8.8 10.3-5.6 10.9-.9C9.2-3 7.6-3.9 6-3.9C6-2.7 5.9-1.6 5.6-.6Z" fill={fill} />
      <path d="M6-3.9C5.4-5.2 4.4-6.1 3-6.6" fill="none" stroke={DEEP} strokeWidth=".7" />
      <rect x="-7.2" y="-1.9" width="14.4" height="4" rx="2" fill="#fff" />
      <path d="M-5 1C-2 1.5 2.4 1.5 5.2 .9" fill="none" stroke="#CFDFEE" strokeWidth=".8" />
      <circle cx="11" cy=".6" r="2.25" fill="#fff" />
      <path d="M10.2 1.7a1.6 1.6 0 0 0 1.9-.4" fill="none" stroke="#CFDFEE" strokeWidth=".6" />
    </g>
  );
}

function PartyHat({ clip }: { clip: string }) {
  return (
    <g transform="translate(18 6.4) rotate(17) translate(0 -5.1)">
      <g clipPath={`url(#${clip})`}>
        <rect x="-7" y="-13" width="14" height="15" fill="#4F8FD8" />
        <path d="M-7-.4L7-5.2M-7-4.4L7-9.2M-7-8.4L7-13.2M-3 2.4L9-1.7" stroke="#FFC83D" strokeWidth="1.7" />
        <path d="M1.2-12L6.5 2H3Z" fill="#1B3F73" opacity=".22" />
      </g>
      <path d={CONE} fill="none" stroke={INK} strokeWidth=".9" strokeLinejoin="round" />
      <circle cx="0" cy="-11.7" r="1.9" fill="#FF7A6E" stroke={INK} strokeWidth=".8" />
      <circle cx="-.6" cy="-12.3" r=".5" fill="#fff" opacity=".8" />
    </g>
  );
}

function Lights() {
  return (
    <>
      <path d="M4.4 26Q18 27.6 31.6 26" fill="none" stroke="#12131A" strokeWidth=".35" />
      {Array.from({ length: 8 }, (_, i) => {
        const x = 5.8 + i * 3.49;
        const y = 26.25 + Math.sin((i / 7) * Math.PI) * 0.55;
        return (
          <g key={i} className="kj-bulb" style={{ animationDelay: `${(i % 4) * 0.28}s` }}>
            <circle cx={x} cy={y} r="1.5" fill={BULBS[i % 4]} opacity=".22" />
            <circle cx={x} cy={y} r=".78" fill={BULBS[i % 4]} />
            <circle cx={x - 0.22} cy={y - 0.25} r=".2" fill="#fff" opacity=".9" />
          </g>
        );
      })}
    </>
  );
}

export function BookingJoystick({ season, sparkAt, shineAt }: { season: FestivePhase; sparkAt: number; shineAt: number }) {
  const id = useId().replace(/:/g, '');
  const url = (name: string) => `url(#${name}${id})`;
  const xmas = season === 'christmas';
  return (
    <svg className="kj-joystick relative h-[min(322px,42svh)] w-[322px] max-w-full" viewBox="0 0 62 62" aria-hidden>
      <defs>
        <radialGradient id={`ball${id}`} cx=".36" cy=".3" r=".8"><stop offset="0" stopColor="#EE6A5D" /><stop offset=".5" stopColor={RED} /><stop offset="1" stopColor={DEEP} /></radialGradient>
        <linearGradient id={`base${id}`} x2="0" y2="1"><stop offset="0" stopColor="#454856" /><stop offset=".45" stopColor="#2E303A" /><stop offset="1" stopColor="#23242C" /></linearGradient>
        <linearGradient id={`rod${id}`}><stop offset="0" stopColor="#fff" /><stop offset=".55" stopColor="#F1EADB" /><stop offset="1" stopColor="#CFC6B4" /></linearGradient>
        <linearGradient id={`tick${id}`} x2="0" y2="1"><stop offset="0" stopColor="#34C872" /><stop offset="1" stopColor="#17914A" /></linearGradient>
        <linearGradient id={`hat${id}`} x2="1" y2="1"><stop offset="0" stopColor="#E9584B" /><stop offset="1" stopColor="#B5372D" /></linearGradient>
        <clipPath id={`cone${id}`}><path d={CONE} /></clipPath>
        <clipPath id={`shape${id}`}><path d={BASE} /></clipPath>
      </defs>
      <g transform="translate(13 14)">
        {season && (
          <>
            <circle cx="18" cy="17" r="30" fill="#fff" opacity=".05" />
            <circle cx="18" cy="17" r="28" fill="#fff" opacity=".07" />
            <circle cx="18" cy="17" r="26" fill="#F7F1E3" />
          </>
        )}
        <ellipse cx="18" cy="38.6" rx="15.5" ry="1.3" fill={INK} opacity=".13" />
        <path d={BASE} fill={url('base')} stroke={INK} strokeLinejoin="round" />
        <path d="M9.6 22.4H26.4" stroke="#6B6F80" strokeWidth=".6" strokeLinecap="round" opacity=".8" />
        {xmas ? (
          <path
            d="M6 24.6C6.2 22 7.6 20.3 10 20.3H14C15.2 20.3 15.2 22 14.2 22.4C13.2 22.8 13.1 23.6 12.1 23.6C11.1 23.6 11 22.9 10.1 23C9 23.1 9.2 24.9 7.9 25.1C7 25.2 6 25.4 6 24.6ZM30 24.6C29.8 22 28.4 20.3 26 20.3H22C20.8 20.3 20.8 21.9 21.8 22.2C22.9 22.5 22.9 23.4 23.9 23.4C24.9 23.4 25.1 22.8 26 23C27 23.2 27 24.7 28.2 25C29 25.2 30 25.4 30 24.6Z"
            fill="#fff" stroke="#C9DAEA" strokeWidth=".35"
          />
        ) : (
          <>
            <ellipse cx="10.4" cy="24.3" rx="1.7" ry="1.05" fill={RED} stroke={INK} strokeWidth=".4" />
            <ellipse cx="10" cy="24" rx=".6" ry=".3" fill="#fff" opacity=".6" />
          </>
        )}
        {season && <Lights />}
        <rect x="4.8" y="27.9" width="26.4" height="8" rx="2.2" fill={CREAM} stroke={RED} />
        <text x="18" y="33.95" textAnchor="middle" className="font-heading" fontWeight="700" fontSize="5.9" letterSpacing=".35" fill={RED}>KHEL-O</text>
        <g clipPath={url('shape')}>
          <path className="kj-shine" style={{ animationDelay: `${shineAt}s` }} d="M-4 20H2L-5 39H-11ZM4.5 20H6L-1 39H-2.5Z" fill="#fff" opacity=".24" />
        </g>
        {/* Swings from where the stick meets the base. */}
        <g transform="translate(18 20.6)">
          <g className="kj-knob">
            <g transform="translate(-18 -20.6)">
              <rect x="16.2" y="10.5" width="3.6" height="10.4" rx="1.2" fill={url('rod')} stroke={INK} strokeWidth=".9" />
              <circle cx="18" cy="6.4" r="6.3" fill={url('ball')} stroke={INK} />
              <ellipse cx="0" cy="0" rx="1.7" ry="1.05" transform={`translate(${xmas ? '15.5 6.9' : season ? '14.6 4.9' : '15.5 3.9'}) rotate(-32)`} fill="#fff" opacity=".88" />
              {xmas ? <SantaHat fill={url('hat')} /> : season ? <PartyHat clip={`cone${id}`} /> : null}
            </g>
          </g>
        </g>
        <path d="M13.1 20.9A4.9 1.55 0 0 0 22.9 20.9A4.9 1.55 0 0 0 19.8 19.5V20.6H16.2V19.5A4.9 1.55 0 0 0 13.1 20.9Z" fill="#F1EADB" stroke={INK} strokeWidth=".9" strokeLinejoin="round" />
        <g className="kj-tick">
          <circle cx="18" cy="41.2" r="5.2" fill={url('tick')} stroke={INK} />
          <path d="M15.5 41.5L17.3 43.2L20.7 39.4" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
        {SPARKS.map(([x, y, late]) => (
          <path key={x} d={starPath(x, y, 1.6)} fill="#5FD38D" className="kj-spark" style={{ animationDelay: `${sparkAt + late}s` }} />
        ))}
      </g>
    </svg>
  );
}
