/** Open roles on the Careers page. The slugs must match ROLES in backend app/api/v1/careers.py. */
export interface Role {
  slug: string;
  title: string;
  type: string;
  stipend: string;
  duration: string;
  location: string;
  summary: string;
  about: string;
  flow: string[];
  does: string[];
  needs: string[];
  gets: string[];
}

export const CAREERS_EMAIL = 'founder@khel-o.com';

export const ROLES: Role[] = [
  {
    slug: 'gaming-cafe-outreach-intern',
    title: 'Gaming Café Outreach Intern',
    type: 'Paid internship',
    stipend: '₹5,000 per month',
    duration: '1 month, may be extended',
    location: 'Remote (work from home)',
    summary: 'Call gaming café owners, get them onto KHEL-O, and get their listings live.',
    about:
      'KHEL-O is a platform where gamers find and book gaming cafés: PC and console gaming lounges with their setups, prices, photos and timings in one place. We are adding hundreds of gaming cafés and need people who can pick up the phone and bring them on board. You will be the first voice of KHEL-O to gaming café owners.',
    flow: [
      'You call a gaming café owner and explain KHEL-O: gamers find and book cafés on it, so the café gets more customers.',
      'If the owner is interested, you collect everything about the café on the call: setups and consoles, games, prices, timings, offers and photos.',
      'You enter it all into the interactive dashboard we give you, one café at a time, so the listing is complete and ready to publish.',
      'The founders check the listing and make it live. You follow up with the owner until it is.',
      'Later you also help with enquiries: when a gamer asks about a café, you call the café, confirm, and get the gamer booked.',
    ],
    does: [
      'Week 1: cold call gaming café owners, introduce KHEL-O and explain how it brings them more gamers.',
      'Week 2: go back to the cafés that showed interest and onboard them, step by step, until they are live.',
      'Get them to agree to join, and collect their details: setups and consoles, games, prices, timings, offers and photos.',
      'Fill every detail into the interactive dashboard we provide, so each café listing is complete and ready to publish.',
      'Handle enquiries for gaming cafés that are listed but not fully onboarded: when a gamer asks about one, call the café, confirm, and get the gamer booked and paid through KHEL-O.',
      'Log every call, outcome and follow-up in the portal, every day.',
      'As the work grows, your role grows with it: you may move between outreach, onboarding and the link between gamers and cafés. You will work directly with the founding team.',
    ],
    needs: [
      'Prior experience in cold calling, outreach or sales is preferred (telecalling, lead generation, customer support, campus ambassador work all count). If you have none, tell us why you will be good at it anyway.',
      'Fluent, natural, native-level conversational English and Hindi. This is a must: you will be on calls all day.',
      'Conviction: you believe in what you are pitching, and it shows in your voice.',
      'Discipline: you show up every day, follow the process and keep your logs honest.',
      'Determination: a "no" is a reason to call back better, not to stop.',
      'Telugu is a big plus.',
      'Confident on phone calls, and comfortable hearing "no" and calling again.',
      'Careful with details such as prices, timings and phone numbers.',
      'Interest in gaming and gaming culture.',
      'A phone, a laptop and a reliable internet connection.',
    ],
    gets: [
      'A paid internship at an early-stage startup, working directly with the founders every day.',
      'A lot to learn: sales, onboarding and how a startup runs, with mentoring from the founders and our advisors, including IIT Bombay alumni.',
      'Real sales, onboarding and customer-handling experience.',
      'Your own intern portal and a full playbook, call script and objection guide.',
      'A certificate and a letter of recommendation on good completion.',
      'A chance to extend beyond the first month.',
    ],
  },
];

export function getRole(slug: string): Role | undefined {
  return ROLES.find((r) => r.slug === slug);
}
