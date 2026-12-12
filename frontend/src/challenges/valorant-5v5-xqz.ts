import type { TeamChallengeConfig } from './types';

/**
 * KHELO Valorant 5v5 Challenge at XQZ Hyderabad (Sat 5 Dec 2026).
 *
 * Everything this challenge's pages SAY lives here: words, photos, sponsors,
 * timeline, rules, FAQ. What the server must ENFORCE (prices, team slots,
 * hold time, the sign-up close time) lives on the challenge row
 * (backend/scripts/seed_valorant_xqz.py) and comes back from the API; the
 * page always shows the server's prices and counts.
 *
 * Words: "Challenge", never "tournament". Never "ticket". Money words are "rewards" (never "prize",
 * "cash" or "win ₹"): payment partners read the site. Very simple English.
 * No Riot or Valorant logo anywhere.
 *
 * TODO before going live: XQZ Instagram, support WhatsApp number, the two
 * sponsors (name, logo, link), free play hours for the top teams.
 */
export const valorant3v3Xqz: TeamChallengeConfig = {
  slug: 'valorant-5v5-xqz',
  title: 'Khelo Valorant 5v5 Challenge',
  titleTop: 'Valorant',
  titleBottom: '5v5 Challenge',
  subtitle: 'A 5v5 Valorant challenge for teams of 5, in person at XQZ Gaming Cafe, Gachibowli. Rewards worth ₹5,000.',
  game: 'Valorant',
  mode: 'Swift Play and Standard 5v5',
  prizeTotal: 5000,

  venue: {
    name: 'XQZ Gaming Cafe',
    shortName: 'XQZ',
    city: 'Hyderabad',
    address: 'Third Floor, Sri Thirumala Platinum, Janardana Hills, Lumbini Avenue, Gachibowli, Hyderabad, Telangana 500032',
    logo: '/challenges/valorant-3v3-xqz/xqz-logo.png',
    googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=XQZ+Hyderabad+Sri+Thirumala+Platinum+Gachibowli',
    instagramHandle: 'xqz.hyderabad',
    bookingSlug: 'xqz-hyderabad-gachibowli',
  },

  links: {
    kheloInstagramHandle: 'khelo.journey',
    communityInvite: 'https://chat.whatsapp.com/FWVq1Iv7EgaDlyspNkS3ps',
    supportWhatsApp: '918142128389',
    supportPhone: '+918142128389',
    supportEmail: 'founder@khel-o.com',
  },

  // Rewards come from XQZ and Team Khelo (a partnership). No sponsor logos yet; the page names them in text.
  sponsors: [],
  nextEditionSlug: 'valorant-5v5-xqz-2',

  nextEditionSlug: 'valorant-5v5-xqz-2',

  edition: {
    dateShort: 'Sat 5 Dec',
    whenValue: 'Sat 5 Dec',
    whenSub: '11 AM check-in',
    checkInNote: 'Check in by 11:45 AM on Sat 5 Dec',
    matchDayTitle: 'Match day · Sat 5 Dec',
    formatNote: 'Quarterfinals are short, fast Swift Play games. Semifinals and final are full Standard Competitive games.',
    practiceNote: 'Book a scrim at XQZ, 1 to 4 Dec.',
    waitlistNote: "it stays open till Friday 4 Dec, 10 PM, and we'll tell you as soon as we decide.",
    fallbackPrice: { team: 1250, solo: 250 },
  },

  dates: {
    registrationCloses: '2026-12-04T22:00:00+05:30',
    bracketDraw: '2026-12-04T16:00:00+05:30',
    reportingTime: '2026-12-05T11:00:00+05:30',
    checkInCloses: '2026-12-05T11:45:00+05:30',
    firstMatch: '2026-12-05T12:00:00+05:30',
  },

  prizes: [
    { place: 1, label: 'Top team', cash: 3000 },
    { place: 2, label: 'Second team', cash: 2000 },
  ],
  prizeExtra: 'Semi-finalists also get Khelo coupons.',
  // The split below is for the admin screens only. The public pages say "rewards worth" the total.
  // (Payment partners read the site, so no cash words in public.)
  sponsorLine: 'Rewards from XQZ and Team Khelo.',

  media: {
    heroVideo: '/challenges/valorant-3v3-xqz/bg/hero-mobile.mp4',
    heroPoster: '/challenges/valorant-3v3-xqz/bg/hero-mobile-poster.webp',
    photos: [
      { src: '/challenges/valorant-3v3-xqz/bg/xqz-hall-1920.webp', srcSmall: '/challenges/valorant-3v3-xqz/bg/xqz-hall-1080.webp', alt: 'The PC hall at XQZ: rows of gaming chairs under blue lights' },
      { src: '/challenges/valorant-3v3-xqz/bg/xqz-play-1080.webp', srcSmall: '/challenges/valorant-3v3-xqz/bg/xqz-play-1080.webp', alt: 'A player in a Valorant game on an XQZ PC' },
      { src: '/challenges/valorant-3v3-xqz/bg/xqz-lounge-1920.webp', srcSmall: '/challenges/valorant-3v3-xqz/bg/xqz-lounge-1080.webp', alt: 'Friends on the sofas in the XQZ console lounge' },
    ],
  },

  provided: {
    headline: 'We provide the gaming PCs. Bring nothing.',
    line: 'No laptop, no PC. Show up at the cafe with your phone and your Riot ID, log in and play.',
    specs: [
      { label: 'Monitor', value: '540Hz' },
      { label: 'Graphics', value: 'RTX 5060 Ti 16GB' },
      { label: 'Processor', value: 'Ryzen 5 9600X' },
      { label: 'Memory', value: '32GB DDR5 6000' },
      { label: 'Storage', value: '1TB NVMe Gen4' },
      // Added after these three (the hero only shows the first three chips).
      { label: 'Mouse', value: 'Logitech Pro X Superlight 2' },
      { label: 'Keyboard', value: 'Logitech G413 TKL SE' },
      { label: 'Headset', value: 'Logitech Pro X Wired Gaming Headset' },
    ],
    extras: 'Every seat is the same build, with the same mouse, keyboard and headset.',
  },

  skirmish: [
    { icon: 'crosshair', text: 'Quarterfinals: Swift Play, first to 5 rounds.' },
    { icon: 'users', text: 'Semifinals and final: Standard Competitive, first to 13.' },
    { icon: 'timer', text: 'Every match is one game. Both teams can agree to play Swift Play in the semifinals and final.' },
  ],

  howItWorks: [
    { icon: 'card', text: 'Sign up on Khelo and pay.' },
    { icon: 'whatsapp', text: 'Join the Khelo community and follow us on Instagram.' },
    { icon: 'instagram', text: 'Friday, 4 Dec: we draw the 8-team bracket live on Instagram. You get your match time.' },
    { icon: 'pin', text: 'Saturday, 5 Dec: come to XQZ by 11:00 AM and check in.' },
    { icon: 'trophy', text: 'Play at your match time. Win and go to the next round.' },
  ],

  timeline: [
    { time: '11:00 AM', text: 'Report and check in' },
    { time: '11:45 AM', text: 'Check-in closes' },
    { time: '12:00 PM', text: 'Quarterfinals start (Swift Play, one game each)' },
    { time: '1:00 PM', text: 'Semifinals (Standard Competitive, one game)' },
    { time: '2:15 PM', text: 'Final (Standard Competitive, one game)' },
    { time: '3:15 PM', text: 'Rewards and photos' },
  ],

  instagramReasons: [
    'Bracket draw goes live here on Friday, 4 Dec',
    'Your match time is posted here first',
    'Live scores on match day',
    'Best plays become reels. You get tagged',
    'Top teams announced here',
  ],

  lateRule: 'Matches start on time. If your team is not ready 5 minutes after your match time, you lose the match.',

  rules: [
    { group: 'Teams', items: [
      'Each team has 5 players. You can add 1 substitute when you sign up.',
      'The players who play must be the ones who signed up. We check names at check-in.',
      'A team can change players only by using its registered substitute.',
      'If a player is missing on match day, Khelo will find you a player so your team can play.',
    ] },
    { group: 'Accounts', items: [
      'Use your own Riot account. All ranks are allowed.',
      'The gaming PCs and peripherals are provided. Do not bring your own PC or laptop. Bring your phone and your Riot ID.',
      'Keep your phone with you. Riot may send a login code to your email.',
      'Log in before your match time. Login problems do not stop the clock.',
    ] },
    { group: 'Match format', items: [
      'Every match is 1 game, 5v5.',
      'Quarterfinals: Swift Play. First team to win 5 rounds wins.',
      'Semifinals: Standard Competitive. First team to win 13 rounds wins. At 12-12 (overtime), play on until one team leads by 2 rounds.',
      'Final: Standard Competitive, same rules as the semifinals (first to 13, overtime at 12-12).',
      'Semifinals and final are Standard Competitive by default. If both teams agree to play Swift Play (first to 5), you can play Swift Play instead. Both captains must agree before the match starts.',
      'Map: coin toss. The team that wins the toss picks the map, and the other team picks its starting side (attack or defense).',
      'Maps in play (current ranked pool): Abyss, Bind, Corrode, Haven, Lotus, Summit and Sunset.',
    ] },
    { group: 'Time', items: [
      'Report at XQZ by 11:00 AM. Check-in closes at 11:45 AM.',
      'Your match starts at the time in the bracket. If your team is not seated 5 minutes after that time, you lose the match.',
      'If only 4 players are there, you can play 4 vs 5 or use your substitute. You cannot wait.',
    ] },
    { group: 'Conduct at the cafe', items: [
      'XQZ is a public place. Keep it clean: no cursing, no abuse, no shouting, no trash talk that crosses the line, in the cafe or in game chat.',
      'Anyone who breaks this is disqualified. No warnings. Your team plays on only if it still has enough players.',
      'Wear your wristband for the whole day. It cannot be removed. If you remove it, you are not allowed to play and you are not allowed back in.',
      'No outside food or drinks inside the cafe. Food and drinks are on sale at the cafe, buy them there.',
      'Players who are still in the tournament cannot step out of the cafe. Once your team is knocked out, you can go outside, but outside food still cannot come in.',
    ] },
    { group: 'During the game', items: [
      'Each team gets 1 pause per game, up to 5 minutes, only for a PC or internet problem.',
      'If a player disconnects in the first 2 rounds, the game restarts. After that, the game continues. If they cannot come back in 5 minutes, the team plays 4 vs 5.',
      'If the power or internet goes off for everyone, the game is played again from 0-0.',
      'Standard Competitive games are longer (about 40 to 50 minutes). Be at your PC and ready before your match time.',
      'No cheats, scripts, macros or changing cafe PC settings. You are disqualified.',
      'No abuse of players or staff. You are disqualified.',
      "The admin's decision is final.",
    ] },
    { group: 'Rewards', items: [
      'Before rewards are given, we check the players match the sign-up names.',
      'Rewards go to the team captain on the same day. The team shares them.',
    ] },
  ],

  faq: [
    { q: 'Do I need to bring my own PC or laptop?', a: 'No. We provide top-spec gaming PCs at XQZ (RTX 5060 Ti 16GB, Ryzen 5 9600X, 540Hz monitor, 32GB RAM). Every seat is the same build and the peripherals are provided. Just come with your phone and your Riot ID, log in and play.' },
    { q: 'What are the PC specs?', a: '540Hz monitor, RTX 5060 Ti 16GB, Ryzen 5 9600X, 32GB DDR5 6000 memory and 1TB NVMe Gen4 storage. Every seat has a Logitech Pro X Superlight 2 mouse, a Logitech G413 TKL SE keyboard and a Logitech Pro X Wired Gaming Headset.' },
    { q: 'What game modes are played?', a: 'Every match is one game. Quarterfinals are Swift Play (first team to win 5 rounds). Semifinals and the final are Standard Competitive (first team to win 13 rounds, with overtime at 12-12 until one team leads by 2). If both teams agree, the semifinals and final can be Swift Play instead.' },
    { q: 'Is it online?', a: 'No. Everyone plays in person, on gaming PCs at XQZ Gaming Cafe, Gachibowli, Hyderabad. Your whole team needs to be there on Sat 5 Dec.' },
    { q: 'My team has fewer than 5 players.', a: 'Sign up as a team and share your link. If a player is missing on the day, we will give you someone to play with.' },
    { q: "I don't have a team.", a: 'Sign up as solo. We will find you teammates.' },
    { q: 'Can I use my own account?', a: 'Yes, you must. Bring your phone, Riot may send a login code to your email.' },
    { q: 'What rank do I need?', a: 'All ranks can join. You may play against much stronger players.' },
    { q: 'What if my team is late?', a: 'You lose that match. Matches do not wait.' },
    { q: 'What if fewer teams join?', a: 'We need at least 4 teams to run it. If fewer join, we will message you straight away.' },
  ],

  agreeLine: 'I joined the Khelo community, I follow Khelo and XQZ on Instagram, I read the rules (if my team is late, we lose the match), and I am OK with my photos and videos from the challenge being posted on Instagram.',

  // {link} is replaced with the captain's invite link.
  shareText: 'I signed us up for the Khelo Valorant 5v5 Challenge in person at XQZ Gaming Cafe, Hyderabad on 5 Dec. We provide the gaming PCs, so just bring your phone and Riot ID. Tap this link, log in, and fill your details: {link}',
  storyLine: "I'm playing the Khelo Valorant 5v5 Challenge",

  disclaimer: 'This challenge is not made, run or supported by Riot Games.',
};
