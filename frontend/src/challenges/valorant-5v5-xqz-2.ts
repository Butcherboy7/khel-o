import type { TeamChallengeConfig } from './types';
import { valorant3v3Xqz as first } from './valorant-5v5-xqz';

/**
 * KHEL-O x XQZ Gaming Cafe Valorant 5v5 Open 2.0, Sat 16 and Sun 17 Jan 2027.
 *
 * The second edition of the same system: it reuses the venue, links, photos and PC specs of the first
 * (valorant-5v5-xqz.ts) and replaces the dates, format, rules and the page's "last time" section.
 * What the server enforces (price, 16 slots, opens/closes, BO3 final, match times) lives on the challenge row:
 * backend/scripts/seed_valorant_open2.py.
 *
 * Words: same rules as the first edition. "Rewards" (never prize/cash/win), nothing about PC price per hour,
 * XQZ's share or any money split, no refund wording, no sponsor promises. Very simple English.
 */
export const valorantOpen2: TeamChallengeConfig = {
  ...first,
  slug: 'valorant-5v5-xqz-2',
  nextEditionSlug: undefined,
  title: 'Khelo x XQZ Valorant 5v5 Open 2.0',
  titleTop: 'Valorant',
  titleBottom: 'Open 2.0',
  subtitle: 'Sat 16 and Sun 17 Jan 2027. 16 teams of 5, in person at XQZ Gaming Cafe, Gachibowli. Rewards worth ₹8,000.',
  mode: 'Standard 5v5',
  prizeTotal: 8000,
  prizes: [
    { place: 1, label: 'Top team', cash: 5000 },
    { place: 2, label: 'Second team', cash: 3000 },
  ],

  edition: {
    dateShort: 'Sat 16 & Sun 17 Jan',
    whenValue: '16 & 17 Jan',
    whenSub: 'Sat + Sun',
    checkInNote: 'Check-in from 10 AM, matches 12 PM sharp, Sat 16 Jan',
    matchDayTitle: 'Two days · 16 and 17 Jan',
    formatNote: 'Every match is one standard 5v5 game, first to 13 rounds. Only the Grand Final is a best of 3.',
    practiceNote: null,
    waitlistNote: "it stays open until sign-ups close, and we'll tell you as soon as a spot opens.",
    fallbackPrice: { team: 1750, solo: 350 },
  },

  launch: {
    opensAt: '2026-12-14T00:00:00+05:30',
    recap: {
      video: '/challenges/valorant-5v5-xqz-2/film-1-0.mp4',
      poster: '/challenges/valorant-5v5-xqz-2/film-1-0-poster.webp',
      label: 'KHEL-O × VALO 1.0',
      caption: 'This was 1.0, at XQZ on 5 Dec. 2.0 is bigger: 16 teams, two days, and only 16 spots.',
    },
    field: [
      { value: '16', label: 'teams' },
      { value: '80', label: 'players' },
      { value: '15', label: 'matches' },
      { value: '2', label: 'days' },
    ],
    lastTime: 'Team NHK won 1.0. Can your team dethrone them?',
    hero: { badge: 'KHEL-O × VALO 2.0', line: '1.0 happened at XQZ on 5 Dec. You missed it? 2.0 is bigger: 16 teams, two days.' },
    heroFilm: { wide: '/challenges/valorant-5v5-xqz-2/hero-wide.mp4', tall: '/challenges/valorant-5v5-xqz-2/hero-tall.mp4' },
    days: [
      {
        day: 'Saturday', date: '16 Jan', checkIn: '10:00',
        steps: [
          { time: '10:00', text: 'Check-in opens' },
          { time: '12:00', text: 'Round of 16 · waves 1 to 4 (12 PM sharp)' },
          { time: '15:40', text: 'Quarter-finals · waves 5 and 6' },
          { time: '17:30', text: 'Semi-finalists known' },
        ],
      },
      {
        day: 'Sunday', date: '17 Jan', checkIn: '10:30',
        steps: [
          { time: '10:30', text: 'Check-in' },
          { time: '11:00', text: 'Semi-final 1' },
          { time: '11:55', text: 'Semi-final 2' },
          { time: '13:05', text: 'Grand Final · best of 3' },
        ],
      },
    ],
  },

  dates: {
    registrationCloses: '2027-01-11T23:59:00+05:30',
    bracketDraw: '2027-01-13T19:00:00+05:30',
    reportingTime: '2027-01-16T10:00:00+05:30',
    checkInCloses: '2027-01-16T11:30:00+05:30',
    firstMatch: '2027-01-16T12:00:00+05:30',
  },

  provided: {
    ...first.provided,
    headline: 'We provide the gaming PCs. You can bring your own accessories.',
    line: 'No laptop, no PC. Show up with your phone and your Valorant ID, log in and play. Want your own gear? Bring your mouse, keyboard or headset.',
    extras: 'Every seat is the same build, with top-of-the-line mouse, keyboard and headset. You can also bring your own mouse, keyboard, headset and mousepad: tell us before the day and the XQZ staff will help you swap them. PCs and laptops are not allowed.',
    heroLine: 'We provide the gaming PCs. You can bring your own mouse, keyboard or headset. Bring your phone and Valorant ID.',
  },

  prizeExtra: 'Other players and semi-finalists get a discount at XQZ.',

  skirmish: [
    { icon: 'crosshair', text: 'Standard 5v5. No Swiftplay.' },
    { icon: 'users', text: 'Single elimination: lose and you are out.' },
    { icon: 'timer', text: 'First to 13 rounds wins the game. Every match is one game, except the Grand Final (best of 3).' },
  ],

  timeline: [
    { time: 'Sat 10:00', text: 'Check-in opens' },
    { time: 'Sat 12:00 PM', text: 'Round of 16 starts, sharp' },
    { time: 'Sat 3:40 PM', text: 'Quarter-finals' },
    { time: 'Sun 11:00', text: 'Semi-final 1' },
    { time: 'Sun 11:55', text: 'Semi-final 2' },
    { time: 'Sun 1:05 PM', text: 'Grand Final (best of 3)' },
  ],

  howItWorks: [
    { icon: 'card', text: 'Sign up on Khelo. It is ₹350 per player.' },
    { icon: 'whatsapp', text: 'Join the Khelo community and the Valorant group, and follow us on Instagram.' },
    { icon: 'instagram', text: 'We draw the 16-team bracket live on Instagram and send your match time.' },
    { icon: 'pin', text: 'Saturday 16 Jan: check in at XQZ from 10:00 AM. Matches start at 12:00 PM sharp.' },
    { icon: 'trophy', text: 'Win and play on. The Grand Final is on Sunday 17 Jan.' },
  ],

  instagramReasons: [
    'The bracket draw goes live here',
    'Your match time is posted here first',
    'Live scores on both days',
    'Best plays become reels. You get tagged',
    'Top teams announced here',
  ],

  lateRule: 'Matches start on time. If your team is not ready 10 minutes after your wave starts, you lose the match.',

  rules: [
    { group: 'Teams', items: [
      'Each team has 5 players, plus 1 free substitute.',
      'The substitute must be declared with their details. If they are not declared, they do not count.',
      'Solo players are welcome. We add you and make you into a team.',
      'Any rank can play. We do not check ranks.',
      'The players who play must be the ones who signed up. We check names at check-in.',
    ] },
    { group: 'Accounts', items: [
      'Use your own Riot account.',
      'The gaming PCs and top-of-the-line peripherals are provided. Do not bring your own PC or laptop. Bring your phone and your Valorant ID.',
      'Bringing your own mouse, keyboard, headset or mousepad? Tell us before the day, and ask the XQZ staff to help you swap them.',
      'You are responsible for any damage you cause to the PCs or peripherals. KHEL-O and XQZ are not responsible for your own accessories.',
      'Keep your phone with you. Riot may send a login code to your email.',
      'Log in before your match time. Login problems do not stop the clock.',
    ] },
    { group: 'Match format', items: [
      'Single elimination, standard 5v5. No Swiftplay.',
      'Every match is 1 game (BO1), first team to win 13 rounds. At 12-12, play on until one team leads by 2 rounds.',
      'The Grand Final is a best of 3. Map 3 is played only if it is 1-1.',
      'Round of 16: no map ban. The team that wins the coin toss picks the map. The other team picks the side (attack or defence).',
      'Quarter-finals onward: a map ban is allowed only if both teams agree and there is enough time. Otherwise the coin toss decides.',
      'A captain who wants a map ban must come early and speak to the organisers and the other captain.',
    ] },
    { group: 'Time', items: [
      'Saturday 16 Jan: check-in opens at 10:00 AM and closes at 11:30 AM. Matches start at 12:00 PM sharp. The Round of 16 and quarter-finals run in 6 waves of 2 matches at the same time, from 12:00 PM to about 5:30 PM.',
      'Want to warm up? Come early and book a PC at XQZ for an hour, before the day or on the day. It is paid like any booking.',
      'There is no free warm-up time: the PCs are rented for the tournament from 12:00 PM.',
      'Sunday 17 Jan: check-in at 10:30 AM. Semi-final 1 at 11:00 AM, Semi-final 2 at 11:55 AM, Grand Final from 1:05 PM.',
      'Your match starts at the time in the bracket. If your team is not ready 10 minutes after your wave starts, you lose the match.',
      'If only 4 players are there, you can play 4 vs 5 or use your substitute. You cannot wait.',
    ] },
    { group: 'Conduct at the cafe', items: [
      'When the organisers call your team to join the party and start your match, join right away. Not following the organisers means disqualification.',
      'XQZ is a public place. Keep it clean: no cursing, no abuse, no shouting, in the cafe or in game chat.',
      'Anyone who breaks this is disqualified. No warnings.',
      'Wear your wristband for the whole day.',
      'No outside food or drinks inside the cafe. Food and drinks are on sale at the cafe.',
    ] },
    { group: 'During the game', items: [
      'Each team gets 1 pause per game, up to 5 minutes, only for a PC or internet problem.',
      'If a round has to be stopped because of a technical or internet error, only that round is played again. The match is not reset and the score before that round stays.',
      'If a player disconnects and cannot come back in 5 minutes, the team plays 4 vs 5.',
      'No cheats, scripts, macros or changing cafe PC settings. You are disqualified.',
      "The organisers' decision is final.",
    ] },
    { group: 'Rewards', items: [
      'Rewards worth ₹8,000 for the top teams.',
      'Rewards go to the team captain on the same day. The team shares them.',
      'Other players and semi-finalists get a discount at XQZ. The exact amount is shared after the event.',
    ] },
  ],

  faq: [
    { q: 'How much is it?', a: '₹350 per player. A captain pays once for the team (₹1,750 for 5 players) and the teammates join free with the captain\'s link. Solo players pay ₹350. The substitute is free.' },
    { q: 'When do sign-ups open and close?', a: 'Sign-ups open on Monday 14 Dec and close on Monday 11 Jan.' },
    { q: 'Do I need to bring my own PC or laptop?', a: 'No. We provide top-spec gaming PCs at XQZ. Every seat is the same build and the top-of-the-line peripherals are provided. Just come with your phone and your Valorant ID, log in and play.' },
    { q: 'What game mode is played?', a: 'Standard 5v5, first to 13 rounds. No Swiftplay. Every match is one game, except the Grand Final, which is a best of 3.' },
    { q: 'Is it online?', a: 'No. Everyone plays in person, on gaming PCs at XQZ Gaming Cafe, Gachibowli, Hyderabad. Your whole team needs to be there on Sat 16 Jan, and the teams still in need to be there on Sun 17 Jan.' },
    { q: 'I do not have a team.', a: 'Sign up as solo for ₹350. We add you and make you into a team with other solo players.' },
    { q: 'My team has fewer than 5 players.', a: 'Sign up as a team and share your link. You can add 1 free substitute. Declare them with their details or they do not count.' },
    { q: 'What rank do I need?', a: 'Any rank can play. You may play against much stronger players.' },
    { q: 'Do you check my Valorant ID or photo ID?', a: 'No. We ask for your rank and Valorant ID for the bracket and the reels.' },
    { q: 'Can we ban a map?', a: 'In the Round of 16, no. From the quarter-finals, only if both teams agree and there is time. Otherwise the coin toss decides. The captain who wants a ban must come early and speak to the organisers and the other captain.' },
    { q: 'Can I bring my own mouse, keyboard or headset?', a: 'Yes. Tell us before the day and ask the XQZ staff to help you swap them. You are responsible for your own accessories and for any damage you cause. The gaming PC is always provided by the cafe. Do not bring a PC or laptop.' },
    { q: 'Can we warm up before our match?', a: 'Matches start at 12:00 PM sharp and the PCs are rented for the tournament from then, so there is no free warm-up time. Come early and book a PC at XQZ for an hour, before the day or on the day.' },
    { q: 'What if there is a PC or internet problem in a match?', a: 'Only the round that was stopped is played again. The match is not reset and the score before that round stays.' },
    { q: 'What if my team is late?', a: 'You lose that match. Matches do not wait.' },
  ],

  agreeLine: 'I joined the Khelo community and the Valorant group, I follow Khelo and XQZ on Instagram, I read the rules (if my team is late, we lose the match), and I am OK with my photos and videos from the event being posted on Instagram.',

  shareText: 'I signed us up for the Khelo x XQZ Valorant 5v5 Open 2.0, in person at XQZ Gaming Cafe, Hyderabad on 16 and 17 Jan. We provide the gaming PCs, so just bring your phone and Valorant ID. Tap this link, log in, and fill your details: {link}',
  storyLine: "I'm playing the Khelo x XQZ Valorant 5v5 Open 2.0",
  linkPreview: {
    image: '/challenges/valorant-5v5-xqz-2/og-v7.jpg',
    width: 1200,
    height: 630,
    title: 'KHEL-O × VALO 2.0 · Valorant 5v5 at XQZ, 16 & 17 Jan',
    description: 'We did 1.0 on 5 Dec: 8 teams, Team NHK won. 2.0 is bigger: 16 teams of 5, two days, in person at XQZ Gaming Cafe, Gachibowli. ₹350 per player. Can your team dethrone NHK?',
  },
};
