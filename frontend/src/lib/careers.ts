/** Open roles on the Careers page. The slugs must match ROLES in backend app/api/v1/careers.py. */
export interface Section { title: string; text: string[] }

export interface Role {
  slug: string;
  title: string;
  type: string;
  stipend: string;
  duration: string;
  location: string;
  summary: string;
  about: string;
  /** Plain explanation of the company and the job, shown before the lists. */
  explain: Section[];
  flow: string[];
  does: string[];
  notDoes: string[];
  needs: string[];
  gets: string[];
  /** How we pick interns, step by step, shown before the form. */
  hiring: string[];
}

export const CAREERS_EMAIL = 'founder@khel-o.com';

export const ROLES: Role[] = [
  {
    slug: 'gaming-cafe-outreach-intern',
    title: 'Gaming Café Sales & Onboarding Intern',
    type: 'Paid internship',
    stipend: '₹5,000 per month',
    duration: '1 month, may be extended',
    location: 'Remote (work from home)',
    summary: 'Call gaming café owners, get them onto KHEL-O, and get their listings live.',
    about:
      'KHEL-O is like BookMyShow, but for gaming cafés. You will be the person who brings gaming cafés onto it: you call the owner, get them to say yes, collect their details and get their listing live.',
    explain: [
      {
        title: 'What is KHEL-O?',
        text: [
          'On BookMyShow you pick a cinema, pick a show and book your seat. You do not call the theatre. KHEL-O does the same for gaming cafés.',
          'A gamer opens KHEL-O, sees the gaming cafés near them with photos, setups, timings and prices, picks a PC or console and a time slot, pays, and the seat is theirs. No phone calls, no walking in and finding it full.',
        ],
      },
      {
        title: 'Why do we need cafés on KHEL-O?',
        text: [
          'A gamer can only book a café that is listed. Every café we add gives gamers one more place to book, and every gamer on KHEL-O is one more chance for a café to fill a seat.',
          'For the café owner it is simple: empty PCs and consoles during slow hours earn nothing. KHEL-O brings gamers who book those hours in advance and pay online, so the owner gets bookings without chasing anyone. That is your pitch, and it is the whole pitch.',
        ],
      },
      {
        title: 'How does KHEL-O earn?',
        text: [
          'We earn a small service fee when a gamer books and pays through KHEL-O. If nobody books, we earn nothing, so we want every café we list to be complete, accurate and attractive to gamers.',
          'You will never discuss fees, commission or payouts with café owners. If an owner asks, you say "the founders will explain this" and pass it on. Your job is to open the door.',
        ],
      },
      {
        title: 'So what is your job?',
        text: [
          'You take a gaming café from "never heard of KHEL-O" to "live on KHEL-O". You call the owner, explain in two minutes what KHEL-O is and why it helps them, and if they say yes, you ask them for the details about their own café and fill it into the dashboard we give you.',
          'The founders check the listing and make it live. You stay with the owner until it is.',
        ],
      },
    ],
    flow: [
      'Call a gaming café owner and tell them, simply, what KHEL-O is: gamers find and book cafés on it, so the café gets more bookings.',
      'If the owner is interested, you ask for details about their café: what setups and consoles they have, which games, their prices, timings, offers and photos. You are collecting information, not teaching them anything about their own café.',
      'Enter it all into the interactive dashboard we give you, one café at a time, until the listing is complete.',
      'The founders review and publish it. You follow up with the owner until it is live.',
      'Later, help gamers: when someone asks about a café that is listed but not fully onboarded, you call the café, confirm the slot, and get the gamer booked.',
    ],
    does: [
      'Week 1: cold call gaming café owners, introduce KHEL-O and get a clear yes or no.',
      'Week 2: go back to the cafés that said yes and onboard them, step by step, until they are live.',
      'Collect each café\'s details: setups and consoles, games, prices, timings, offers and photos.',
      'Fill them into the dashboard accurately, so every listing is complete and ready to publish.',
      'Make about 200 calls a week, around 40 a day, and log every call, outcome and follow-up in the dashboard.',
      'Handle gamer enquiries for cafés that are listed but not fully onboarded: call the café, confirm, and get the gamer booked and paid through KHEL-O.',
      'As the work grows, your role grows with it: you may move between sales, onboarding and the link between gamers and cafés. You work directly with the founding team.',
    ],
    notDoes: [
      'You do not tell cafés what to charge or how to run their café. You ask what they charge and record it.',
      'You do not explain prices or fees to owners, and you never promise money, commission or payouts.',
      'You are not doing technical work, design or social media.',
    ],
    needs: [
      'Prior experience in cold calling, outreach or sales is preferred (telecalling, lead generation, customer support, campus ambassador work all count). If you have none, tell us why you will be good at it anyway.',
      'Conviction: you believe in what you are pitching, and it shows in your voice.',
      'Discipline: you show up every day, follow the process and keep your logs honest.',
      'Determination: a "no" is a reason to call back better, not to stop.',
      'Fluent, natural, native-level conversational English and Hindi. This is a must: you will be on calls all day.',
      'Telugu is a big plus.',
      'Careful with details such as prices, timings and phone numbers.',
      'Interest in gaming and gaming culture.',
      'A phone, a laptop and a reliable internet connection.',
    ],
    hiring: [
      'Apply below with your details and résumé. It takes about 5 minutes.',
      'The same minute, we email you our 5-page guide and a short task: a 60 to 90 second video of you explaining KHEL-O in your own words. No script, no editing. Film it on your phone.',
      'Upload the video to Google Drive, set it to "Anyone with the link can view", and paste the link on the page in your email. Please send it within 48 hours.',
      'Two of us watch every video ourselves. We listen for how naturally you explain, how clearly you think, and how you would talk to a café owner.',
      'If we like it, we do a short 5 to 10 minute practice pitch call with a founder, then a one-week trial with a small daily calling target.',
    ],
    gets: [
      'A paid internship at an early-stage startup, working directly with the founders every day.',
      'A lot to learn: sales, onboarding and how a startup runs, with mentoring from the founders and our advisors, including IIT Bombay alumni.',
      'Real sales, onboarding and customer-handling experience.',
      'Your own dashboard and a full playbook, call script and objection guide.',
      'A certificate and a letter of recommendation on good completion.',
      'A chance to extend beyond the first month.',
    ],
  },
];

export function getRole(slug: string): Role | undefined {
  return ROLES.find((r) => r.slug === slug);
}
