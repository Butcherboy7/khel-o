import type { Config } from 'tailwindcss';

/**
 * A theme colour from a CSS variable that still honours Tailwind's opacity
 * modifier. A bare 'var(--x)' string can't be split into channels, so
 * `bg-primary/80`, `ring-primary/15`, `bg-error/10`… used to render nothing.
 * A numeric modifier now mixes the colour with transparent; plain classes
 * keep the variable as is.
 */
function token(name: string): string {
  // Tailwind accepts a function here at runtime; its types only list strings.
  const color = ({ opacityValue }: { opacityValue?: string | number }) => {
    const o = opacityValue === undefined ? '' : String(opacityValue);
    return o === '' || o.startsWith('var(') || o === '1'
      ? `var(${name})`
      : `color-mix(in srgb, var(${name}) calc(${o} * 100%), transparent)`;
  };
  return color as unknown as string;
}

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    // Class names also live in helpers and constants; without these they are silently dropped.
    './src/lib/**/*.{ts,tsx}',
    './src/constants/**/*.{ts,tsx}',
    './src/challenges/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      /* ── Colors ── */
      colors: {
        primary: {
          DEFAULT: token('--primary'),
          dark: token('--primary-dark'),
        },
        secondary: token('--secondary'),
        accent: token('--accent'),
        surface: token('--surface'),
        card: token('--card'),
        'text-primary': token('--text-primary'),
        'text-secondary': token('--text-secondary'),
        'text-technical': token('--text-technical'),
        border: token('--border'),
        success: token('--success'),
        'success-dark': token('--success-dark'),
        warning: token('--warning'),
        error: token('--error'),
      },

      /* ── Typography ── */
      fontFamily: {
        heading: ['var(--font-space-grotesk)', 'sans-serif'],
        body: ['var(--font-plus-jakarta)', 'sans-serif'],
        data: ['var(--font-jetbrains-mono)', 'monospace'],
      },
      fontSize: {
        /* Display — login hero headline */
        'display': ['2rem', { lineHeight: '1.1', letterSpacing: '-0.02em', fontWeight: '700' }],
        /* H1 — page titles */
        'h1': ['1.5rem', { lineHeight: '1.2', fontWeight: '700' }],
        /* H2 — section titles */
        'h2': ['1.25rem', { lineHeight: '1.3', fontWeight: '600' }],
        /* H3 — card titles */
        'h3': ['1rem', { lineHeight: '1.3', fontWeight: '600' }],
        /* H4 — subsections */
        'h4': ['0.875rem', { lineHeight: '1.3', fontWeight: '600' }],
        /* Body default */
        'body': ['0.875rem', { lineHeight: '1.5', fontWeight: '400' }],
        /* Body emphasis */
        'body-emphasis': ['0.875rem', { lineHeight: '1.5', fontWeight: '500' }],
        /* Caption */
        'caption': ['0.75rem', { lineHeight: '1.4', fontWeight: '400' }],
        /* Overline / Label — 11px is the floor at which an uppercase, tracked
           label still resolves on a phone. Anything that names a number the
           user has to act on uses `caption` (12px) instead. */
        'overline': ['0.6875rem', { lineHeight: '1.2', letterSpacing: '0.05em', fontWeight: '600' }],
        /* Price large (KPI values) */
        'price-lg': ['1.75rem', { lineHeight: '1.1', fontWeight: '700' }],
        /* Price inline */
        'price-sm': ['0.8rem', { lineHeight: '1.3', fontWeight: '600' }],
        /* Reference code — 12px floor: booking references get read aloud across
           a counter, so they have to survive a glance on a phone. */
        'ref': ['0.75rem', { lineHeight: '1.3', letterSpacing: '0.05em', fontWeight: '400' }],
        /* Badge / pill */
        'badge': ['0.6875rem', { lineHeight: '1.1', fontWeight: '600' }],
        /* Button label */
        'btn': ['0.875rem', { lineHeight: '1', fontWeight: '500' }],
      },

      /* ── Spacing (8px base grid) ── */
      spacing: {
        '0.5': '2px',
        '1': '4px',
        '1.5': '6px',
        '2': '8px',
        '3': '12px',
        '4': '16px',
        '5': '20px',
        '6': '24px',
        '7': '28px',
        '8': '32px',
        '9': '36px',
        '10': '40px',
        '12': '48px',
        '14': '56px',
        '16': '64px',
        '18': '72px',
        '20': '80px',
        '24': '96px',
      },

      /* ── Border Radius ── */
      borderRadius: {
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        '2xl': 'var(--radius-2xl)',
        '3xl': 'var(--radius-3xl)',
      },

      /* ── Shadows (3 elevation levels) ── */
      boxShadow: {
        card: 'var(--shadow-card)',
        float: 'var(--shadow-float)',
        overlay: 'var(--shadow-overlay)',
      },

      /* ── Animation Durations ── */
      transitionDuration: {
        fast: 'var(--duration-fast)',
        normal: 'var(--duration-normal)',
        slow: 'var(--duration-slow)',
      },

      /* ── Easing ── */
      transitionTimingFunction: {
        'ease-out-expo': 'var(--ease-out)',
        'ease-in': 'var(--ease-in)',
        'ease-in-out': 'var(--ease-in-out)',
      },

      /* ── Z-Index ── */
      zIndex: {
        dropdown: 'var(--z-dropdown)',
        sticky: 'var(--z-sticky)',
        nav: 'var(--z-nav)',
        overlay: 'var(--z-overlay)',
        modal: 'var(--z-modal)',
        toast: 'var(--z-toast)',
      },

      /* ── Max Width ── */
      maxWidth: {
        content: 'var(--content-max-width)',
        wide: 'var(--content-wide-max-width)',
        owner: 'var(--owner-max-width)',
        admin: 'var(--admin-max-width)',
      },

      /* ── Width ── */
      width: {
        sidebar: 'var(--sidebar-width)',
        'owner-sidebar': 'var(--owner-sidebar-width)',
      },

      /* ── Padding for sidebar offsets ── */
      padding: {
        sidebar: 'var(--sidebar-width)',
        'owner-sidebar': 'var(--owner-sidebar-width)',
      },

      /* ── Height ── */
      height: {
        nav: 'var(--nav-height)',
        'bottom-nav': 'var(--bottom-nav-height)',
        /* `h-input` / `h-btn` were used across the app (Input, Select, and every
           hand-rolled filter control) but only ever existed under `minHeight`,
           so Tailwind emitted no rule and the class was a silent no-op — which
           is why text fields rendered at their ~26px intrinsic height instead of
           the 48px the design system specifies. */
        input: 'var(--input-height)',
        btn: 'var(--button-min-height)',
      },

      /* ── Min Height ── */
      minHeight: {
        btn: 'var(--button-min-height)',
        input: 'var(--input-height)',
        'bottom-nav': 'var(--bottom-nav-height)',
      },

      /* ── Keyframes for skeleton pulse & content entrance ── */
      keyframes: {
        'skeleton-pulse': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.5' },
        },
        'fade-in-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        // Rotates a conic-gradient sweep behind the card to read as a slow,
        // premium light pass rather than a blinking "sale" pulse. Opacity
        // never modulates — that would read as glow-throb clutter.
        // GTA 6 sticker: a light pass that sweeps across the ribbon, then rests.
        'gta-sheen': {
          '0%, 55%': { transform: 'translateX(-130%)' },
          '100%': { transform: 'translateX(130%)' },
        },
        // Slow push-in on the GTA 6 art that is on screen.
        'gta-drift': {
          '0%': { transform: 'scale(1)' },
          '100%': { transform: 'scale(1.08)' },
        },
        'live-sweep': {
          '0%': { transform: 'rotate(0deg)' },
          '100%': { transform: 'rotate(360deg)' },
        },
        // Separate from live-sweep so the dot can breathe faster (it signals
        // "active now") without speeding up the border, which would look busy.
        'live-dot': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.4' },
        },
        // Owner-guide ⓘ icons: an expanding ring (not a size change) so the
        // icon stays put and legible while still catching a new owner's eye.
        'guide-ring': {
          '0%': { boxShadow: '0 0 0 0 rgb(229 77 66 / 0.55)' },
          '70%': { boxShadow: '0 0 0 7px rgb(229 77 66 / 0)' },
          '100%': { boxShadow: '0 0 0 0 rgb(229 77 66 / 0)' },
        },
        // Challenge podium: each place rises in, 3rd → 2nd → 1st.
        'podium-rise': {
          '0%': { opacity: '0', transform: 'translateY(24px) scale(0.92)' },
          '70%': { opacity: '1', transform: 'translateY(-4px) scale(1.03)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        // One light pass across the champion's card, then it rests.
        'champ-shine': {
          '0%': { transform: 'translateX(-120%) skewX(-20deg)' },
          '100%': { transform: 'translateX(220%) skewX(-20deg)' },
        },
        'win-pop': {
          '0%': { opacity: '0', transform: 'scale(0.6) rotate(-8deg)' },
          '60%': { opacity: '1', transform: 'scale(1.12) rotate(3deg)' },
          '100%': { opacity: '1', transform: 'scale(1) rotate(0)' },
        },
      },
      animation: {
        'podium-rise': 'podium-rise 0.7s cubic-bezier(0.22, 1, 0.36, 1) both',
        'champ-shine': 'champ-shine 1.4s ease-out 1.2s both',
        'win-pop': 'win-pop 0.8s cubic-bezier(0.22, 1, 0.36, 1) 0.2s both',
        'skeleton-pulse': 'skeleton-pulse 2s ease-in-out infinite',
        'fade-in-up': 'fade-in-up var(--duration-slow) var(--ease-out) both',
        'live-sweep': 'live-sweep 6s linear infinite',
        'gta-sheen': 'gta-sheen 3.6s ease-in-out infinite',
        'gta-drift': 'gta-drift 7s ease-out both',
        'live-dot': 'live-dot 2s ease-in-out infinite',
        'guide-ring': 'guide-ring 1.8s ease-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
