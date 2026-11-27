/**
 * Copy for the GTA 6 console, PC and character pages. Every fact here was checked on FACTS_CHECKED against
 * press reports (sources in docs/seo/2026-11-28-expansion/02-gta6-pc-consoles-price-characters.md) and MUST be
 * re-checked against Rockstar's own pages before each publish. Change a fact here once; every page reads it.
 */
export const GTA6_FACTS_CHECKED = '28 November 2026';

export interface InfoSection {
  id: string;
  title: string;
  body: string[];
  /** Short bullet list under the body. */
  points?: string[];
}

export interface Gta6InfoPageContent {
  slug: 'pc' | 'ps5' | 'xbox' | 'characters';
  /** Google title (without the brand suffix). Punchy and true. */
  title: string;
  description: string;
  h1: string;
  /** The line under the heading, before the booking strip. */
  lead: string;
  /** Booking strip heading. */
  bookTitle: string;
  bookNote: string;
  sections: InfoSection[];
  faq: { question: string; answer: string }[];
  related: { href: string; label: string }[];
  crumb: string;
}

export const GTA6_INFO: Record<Gta6InfoPageContent['slug'], Gta6InfoPageContent> = {
  pc: {
    slug: 'pc',
    crumb: 'GTA 6 on PC',
    title: 'GTA 6 PC: Not Out Yet. Play It in Hyderabad Right Now',
    description: `Is GTA 6 on PC? Not officially: Rockstar has announced no PC date. What is confirmed, what Project Leonida was, and how to play GTA 6 on PS5 at a Hyderabad café today. Checked ${GTA6_FACTS_CHECKED}.`,
    h1: "GTA 6 on PC: what's real and what isn't",
    lead: `PC isn't out yet, but you can try the game today. Book a PS5 café in Hyderabad below. Facts checked ${GTA6_FACTS_CHECKED}.`,
    bookTitle: "PC isn't released. Play GTA 6 on PS5 in Hyderabad now",
    bookNote: 'Pick a café, choose a time, pay. Walk in with a QR pass.',
    sections: [
      {
        id: 'official',
        title: 'Is GTA 6 officially on PC?',
        body: [
          `No. As of ${GTA6_FACTS_CHECKED}, Grand Theft Auto VI is available on PlayStation 5 and Xbox Series X|S only. Rockstar has not listed a PC version, a PC date, a PC store page or PC system requirements.`,
        ],
      },
      {
        id: 'date',
        title: 'Has Rockstar announced a PC release date?',
        body: [
          'No. One report in October 2026, citing anonymous sources, said a PC version was planned for early 2027. Rockstar did not comment, so treat it as a rumour, not a date.',
          'For context only: GTA V launched on consoles in 2013 and reached PC in 2015. That is history, not a prediction.',
        ],
      },
      {
        id: 'leonida',
        title: 'What was Project Leonida?',
        body: [
          'Project Leonida was an unofficial, fan-led attempt to run the console game on PC. It is not made by Rockstar, and KHEL-O and its partner cafés have nothing to do with it.',
          'Take-Two filed a copyright (DMCA) takedown with GitHub, processed on 24 November 2026, and the main repository and thousands of copies were removed. Take-Two said the project was built from stolen console files. Reports differ on whether its creator has stopped, and no court has ruled.',
        ],
      },
      {
        id: 'unofficial',
        title: 'Unofficial vs official: how to tell',
        body: ['An official PC release comes from Rockstar and the stores it names, with a date, a store page and system requirements. Anything else is not an official release.'],
        points: [
          'Be careful with any "GTA 6 PC download", "leaked build", key generator or installer. These are common malware bait.',
          'Do not run files from unknown sites. We do not link to any.',
          "Trust only Rockstar's own website and Newswire for PC news.",
        ],
      },
      {
        id: 'console',
        title: 'Where GTA 6 is available right now',
        body: [`GTA 6 came out on 19 November 2026 on PS5 and Xbox Series X|S. If you do not own a console, a PS5 gaming café is the quickest way to play it: no PC needed, no download, no console to buy.`],
      },
    ],
    faq: [
      { question: 'Is GTA 6 coming to PC?', answer: 'Rockstar has not announced a PC version. One unconfirmed report mentions early 2027. Until Rockstar says so, there is no PC date.' },
      { question: 'Can I download GTA 6 for PC?', answer: 'There is no official PC download. Sites offering one are fake or unsafe. Play it on PS5 at a café instead.' },
      { question: 'What was Project Leonida?', answer: 'An unofficial fan project to run the console game on PC. Take-Two had it removed from GitHub in November 2026.' },
      { question: 'Where can I play GTA 6 without a console?', answer: 'At a PS5 gaming café. KHEL-O lists cafés in Hyderabad where you can book a slot and pay online.' },
    ],
    related: [
      { href: '/gta6/hyderabad', label: 'GTA 6 cafés in Hyderabad' },
      { href: '/gta6/price', label: 'GTA 6 price and café cost' },
      { href: '/gta6/online', label: 'Play GTA 6 without a console' },
      { href: '/gta6/ps5', label: 'GTA 6 on PS5' },
    ],
  },
  ps5: {
    slug: 'ps5',
    crumb: 'GTA 6 on PS5',
    title: 'GTA 6 on PS5, Slim or Pro: What Actually Differs',
    description: `GTA 6 on PS5: the standard PS5, PS5 Slim and PS5 Pro all play the same game. What differs, and where to play it at a Hyderabad café. Checked ${GTA6_FACTS_CHECKED}.`,
    h1: 'GTA 6 on PS5, PS5 Slim and PS5 Pro',
    lead: 'One game, three consoles. Here is what actually changes, and where you can play it today.',
    bookTitle: 'Play GTA 6 on PS5 in Hyderabad',
    bookNote: 'PS5 cafés taking bookings now. We list the setup each café confirms.',
    sections: [
      {
        id: 'same',
        title: 'Do the standard PS5 and PS5 Slim play the same game?',
        body: ['Yes. The PS5 Slim is a redesigned standard PS5. GTA 6 is the same game on both, with the same graphics and frame rate.'],
      },
      {
        id: 'pro',
        title: 'What does the PS5 Pro change?',
        body: [
          'According to Digital Foundry\'s analysis (18 November 2026), the PS5 Pro uses Sony\'s PSSR upscaling to look closest to native 4K, and adds ray-traced shadows. Base PS5 renders around 1440p with a softer upscale.',
          'All consoles target 30 frames per second. No 60 fps mode has been confirmed.',
        ],
      },
      {
        id: 'cafe',
        title: 'Which console will the café have?',
        body: ['Each café sets up its own consoles. KHEL-O shows the setup a café has confirmed on its page. If you want a PS5 Pro, check the café page or ask on WhatsApp before you book.'],
      },
    ],
    faq: [
      { question: 'Is GTA 6 different on PS5 Slim?', answer: 'No. The PS5 Slim is the same console in a smaller body. GTA 6 plays the same.' },
      { question: 'Is GTA 6 better on PS5 Pro?', answer: 'Digital Foundry reports a sharper image and ray-traced shadows on PS5 Pro. The frame rate target is the same, 30 fps.' },
      { question: 'Can I play GTA 6 at a café without a PS5?', answer: 'Yes. Book a slot at a PS5 café on KHEL-O and play there.' },
    ],
    related: [
      { href: '/gta6/xbox', label: 'GTA 6 on Xbox' },
      { href: '/gta6/pc', label: 'GTA 6 on PC' },
      { href: '/gta6/price', label: 'GTA 6 price' },
      { href: '/gta6/hyderabad', label: 'GTA 6 cafés in Hyderabad' },
    ],
  },
  xbox: {
    slug: 'xbox',
    crumb: 'GTA 6 on Xbox',
    title: 'GTA 6 on Xbox Series X vs S: Which One Wins?',
    description: `GTA 6 on Xbox: Series X vs Series S, what Digital Foundry found, and where to play GTA 6 on a PS5 at a Hyderabad café today. Checked ${GTA6_FACTS_CHECKED}.`,
    h1: 'GTA 6 on Xbox Series X and Series S',
    lead: 'Series X is the one to pick. Series S works, but it is the weakest way to play. Here is why, and a quick way to play today.',
    bookTitle: 'Want to play it now? PS5 cafés in Hyderabad',
    bookNote: "KHEL-O's GTA 6 cafés run PS5. Book one in a minute.",
    sections: [
      {
        id: 'verdict',
        title: 'Series X or Series S for GTA 6?',
        body: [
          'Digital Foundry (18 November 2026) reports the Series X renders around 1440p, like the base PS5. The Series S renders far lower, around 720p upscaled with FSR 4, and is the weakest console version. All consoles target 30 fps.',
          'If you can choose, Series X gives the better picture. Series S is the budget way in.',
        ],
      },
      {
        id: 'cafes',
        title: 'Xbox at a café',
        body: ["Today KHEL-O's GTA 6 cafés run PS5. We will add Xbox when a café confirms it. Want Xbox near you? Tell us on WhatsApp and we ask cafés."],
      },
    ],
    faq: [
      { question: 'Is GTA 6 out on Xbox?', answer: 'Yes, on Xbox Series X|S since 19 November 2026. There is no version for older Xbox One consoles.' },
      { question: 'Which Xbox is best for GTA 6?', answer: 'The Series X. Digital Foundry reports the Series S is the weakest version, rendering far lower.' },
      { question: 'Can I play GTA 6 on an Xbox at a café?', answer: "KHEL-O's GTA 6 cafés currently run PS5. Message us on WhatsApp to ask for an Xbox café." },
    ],
    related: [
      { href: '/gta6/ps5', label: 'GTA 6 on PS5' },
      { href: '/gta6/pc', label: 'GTA 6 on PC' },
      { href: '/gta6/price', label: 'GTA 6 price' },
      { href: '/gta6/hyderabad', label: 'GTA 6 cafés in Hyderabad' },
    ],
  },
  characters: {
    slug: 'characters',
    crumb: 'GTA 6 characters',
    title: 'GTA 6 Characters: Lucia and Jason, Official Facts Only',
    description: `Who you play as in GTA 6: Lucia Caminos and Jason Duval, from Rockstar's official character list. No spoilers, no guesses. Then play it at a Hyderabad café. Checked ${GTA6_FACTS_CHECKED}.`,
    h1: 'GTA 6 characters: who you play as',
    lead: 'Official facts only, no spoilers. Then go and play it.',
    bookTitle: 'Play as Lucia and Jason in Hyderabad',
    bookNote: 'PS5 cafés taking bookings now.',
    sections: [
      {
        id: 'leads',
        title: 'The two playable leads',
        body: [
          "Rockstar's official GTA VI material names two lead characters: Lucia Caminos and Jason Duval. Many other names circulate online; we list only what Rockstar itself has published.",
        ],
        points: ['Lucia Caminos, playable lead.', 'Jason Duval, playable lead.'],
      },
      {
        id: 'spoilers',
        title: 'What we leave out',
        body: ['No story detail, no biographies beyond what Rockstar publishes, and no names of actors until Rockstar credits them. Spoilers, when we add any, sit under a clearly marked heading.'],
      },
    ],
    faq: [
      { question: 'Who are the main characters in GTA 6?', answer: "Rockstar's official list names Lucia Caminos and Jason Duval as the two playable leads." },
      { question: 'Can I play GTA 6 without buying it?', answer: 'Yes. Book a slot at a PS5 café on KHEL-O and play there.' },
    ],
    related: [
      { href: '/gta6/ps5', label: 'GTA 6 on PS5' },
      { href: '/gta6/hyderabad', label: 'GTA 6 cafés in Hyderabad' },
      { href: '/gta6/price', label: 'GTA 6 price' },
    ],
  },
};

export const GTA6_INFO_SLUGS = Object.keys(GTA6_INFO) as Gta6InfoPageContent['slug'][];
