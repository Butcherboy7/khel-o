/**
 * Every "?" on the intern desk and every "Show me how" walkthrough reads from here.
 * Words are for someone who has never used a work tool: short, one idea per line, no jargon.
 */
export type GuideId = 'welcome' | 'cafe' | 'call' | 'profile' | 'setups' | 'photos' | 'confirm' | 'internal' | 'checklist' | 'send' | 'cafes' | 'followups';

export interface GuideStep {
  /** CSS selector of the thing to point at. The first visible match wins; a step with nothing visible is skipped. */
  target: string;
  title: string;
  body: string;
  /** On a phone the café page has tabs. Switch to this one before pointing. */
  tab?: 'work' | 'card' | 'history';
}
export interface Guide { title: string; tip: string; steps: GuideStep[]; doubts: { q: string; a: string }[] }

export const GUIDES: Record<GuideId, Guide> = {
  welcome: {
    title: 'Your desk',
    tip: 'Start at the top and work down. Red button calls, green button opens WhatsApp. It is the same on every screen.',
    steps: [
      { target: '[data-tour="high-priority"]', title: 'High priority', body: 'Your founder picked these. Tap a café, send the message, and tick each answer when it comes.' },
      { target: '[data-tour="call-and-fill"]', title: 'Call and fill', body: 'These owners said yes but did not fill the form. Call them and take the details yourself.' },
      { target: '[data-tour="owner-jobs"]', title: 'Owners to message', body: 'These owners left something out. Tap one to see what is missing, then tap green. The list is already typed.' },
      { target: '[data-tour="next"]', title: 'Cafés to contact', body: 'Number 1 is the most important. Red Call rings them. Green WhatsApp opens the chat with the form link already typed.' },
      { target: '[data-tour="stats"]', title: 'Your day so far', body: 'Every call you log is counted here. You don’t need to keep a list anywhere.' },
      { target: '[data-tour="followups-link"]', title: 'Follow-ups', body: 'When someone says “call me later”, it comes back here at the right time. A red number means something is due.' },
      { target: '[data-tour="practice"]', title: 'Practice Café', body: 'A pretend café only you can see. Try every button here first. Nothing goes live.' },
      { target: '[data-tour="nav"]', title: 'Moving around', body: 'Today, My cafés, Follow-ups and Help are always here. Stuck? Tap Help.' },
      { target: '[data-tour="find-m"], [data-tour="find"]', title: 'Find any café', body: 'Tap the magnifying glass and type a name, area or phone number. A café calling you back? Type their number to see who it is.' },
    ],
    doubts: [
      { q: 'Where do I start?', a: 'Tap the red Call on number 1. The café page then tells you each step.' },
      { q: 'Nothing to call?', a: 'Check Follow-ups, or ask your founder for more cafés.' },
      { q: 'Can I break something?', a: 'No. Nothing goes live until your founder checks it. Try anything on the Practice Café.' },
      { q: 'How do I find a café quickly?', a: 'Tap the magnifying glass at the top (on a computer, press Ctrl+K). Type the name, the area, or their phone number.' },
      { q: 'A number is calling me. Which café is it?', a: 'Tap the magnifying glass and type the number. We show the café it belongs to.' },
    ],
  },
  cafe: {
    title: 'The café page',
    tip: 'One page for one café: call them, note what happened, fill in what they tell you, then send it to your founder.',
    steps: [
      { target: '[data-tour="next-step"]', title: 'Do this next', body: 'This box always says the one thing to do now. Just follow it, step by step.' },
      { target: '[data-tour="call-buttons"]', title: 'Call the café', body: 'Red rings them. Green opens WhatsApp with the form link typed. Below are other ways in, like a second number or Instagram, if we found them.' },
      { target: '[data-tour="call-script"]', title: 'What to say', body: 'Read this while it rings. Tap Hindi if that is easier.' },
      { target: '[data-tour="call-outcomes"]', title: 'After the call', body: 'Tap what happened. That’s all. We set the reminder for you.' },
      { target: '#sec-profile', title: 'Fill in what they tell you', body: 'Type the answers into these boxes while you talk. Everything saves by itself.' },
      { target: '[data-tour="checklist"]', title: 'What’s still missing', body: 'Orange circles are what’s left. Tap one and we take you to the right box.', tab: 'card' },
      { target: '[data-testid="submit-bar"]', title: 'Send for review', body: 'When nothing is missing, tap Send. Your founder checks it and puts it live.', tab: 'work' },
    ],
    doubts: [
      { q: 'Do I have to fill everything?', a: 'No. Only what the checklist marks for “Basic”. The rest is a bonus.' },
      { q: 'Do I need to press Save?', a: 'No. It saves by itself as you type. You’ll see “All changes saved” at the bottom.' },
      { q: 'My internet went off.', a: 'Keep typing. Your work stays on your phone and saves when the internet is back.' },
    ],
  },
  call: {
    title: 'Calling',
    tip: 'Call, read “What to say”, then tap one button for what happened.',
    steps: [
      { target: '[data-tour="call-buttons"]', title: 'Call', body: 'Red rings them. Green opens WhatsApp with the form link already typed.' },
      { target: '[data-tour="call-script"]', title: 'What to say', body: 'Hello, why you’re calling, 4 questions, photos, thank you. In English or Hindi.' },
      { target: '[data-tour="call-outcomes"]', title: 'Tap what happened', body: 'No answer, busy, call back later, spoke to staff or the owner. One tap.' },
      { target: '[data-tour="call-more"]', title: 'Something else?', body: 'Sent them a WhatsApp or Instagram message, or want to write a note? It’s in here.' },
      { target: '[data-tour="history"]', title: 'Made a mistake?', body: 'Everything you tap shows here. Tap Undo within a minute to take it back.', tab: 'history' },
    ],
    doubts: [
      { q: 'Nobody picked up.', a: 'Tap “No answer”. After 3 tries we remind you to try again next week. If the café has a second number or Instagram, try that too.' },
      { q: 'They said “call later”.', a: 'Tap “Call back later” and pick a time. It shows up in Follow-ups at that time.' },
      { q: 'I tapped the wrong button.', a: 'Tap Undo on the black message at the bottom, or in History, within a minute.' },
      { q: 'They ask about money or commission.', a: 'Say: “Our founder will call you and explain everything.” Never promise a price, discount or payment.' },
      { q: 'The number is wrong.', a: 'Tap “Wrong number”, then find the right one with “Find on Google Maps”.' },
      { q: 'They want details on WhatsApp.', a: 'Tap “Something else happened” → “Owner wants it on WhatsApp”. We remind you tomorrow.' },
    ],
  },
  profile: {
    title: 'The café details',
    tip: 'Name, address, phone and opening hours. Most of it is on their Google Maps page.',
    steps: [
      { target: '[data-tour="smart-paste"]', title: 'Paste, don’t type', body: 'Copy the owner’s WhatsApp message or a Maps or Instagram link, then tap here. We fill the phone, timings, links and more for you.' },
      { target: '[data-tour="lookup"]', title: 'Look it up first', body: 'Opens Google Maps or Instagram with the café already searched.' },
      { target: '[data-check="phone"]', title: 'Phone number', body: 'The number gamers will call. Copy it from Google Maps.' },
      { target: '[data-check="maps"]', title: 'Google Maps link', body: 'On Google Maps: open the café → Share → Copy link. Paste it here.' },
      { target: '[data-check="hours"]', title: 'Opening hours', body: 'Tap the usual hours, like 11 am – 11 pm, or pick them here. Open all day and night? Tap “24 hours”.' },
    ],
    doubts: [
      { q: 'The owner sent everything on WhatsApp.', a: 'Copy their message, then tap “Paste what the owner sent” at the top of The café. Tick what is right and tap Fill in.' },
      { q: 'How do I get the Google Maps link?', a: 'Tap “Find on Google Maps”, open the café, tap Share, then Copy link. Come back and paste it.' },
      { q: 'They close after midnight.', a: 'Just pick the time, like 2:00 AM. We understand it closes after midnight.' },
      { q: 'I don’t know the pincode.', a: 'Leave it empty. It’s optional.' },
      { q: 'Instagram says the handle is wrong.', a: 'Type only the name after the @, like abc.gaming. No link, no spaces.' },
    ],
  },
  setups: {
    title: 'What they have, and prices',
    tip: 'Tap each kind of setup they have, type how many, and the price per hour.',
    steps: [
      { target: '[data-check="inventory"]', title: 'Tap what they have', body: 'Gaming PCs, PS5, Xbox… Tap each one they have. Pool or VR are under “Add an activity”.' },
      { target: '[data-testid="setup-card"]', title: 'How many', body: 'Type how many they have of this one. Change the name if they call it something else.' },
      { target: '[data-tour="price"]', title: 'The price', body: 'Type the price for one hour, then pick whether it’s for one PC or for each player.' },
      { target: '[data-tour="packages"]', title: 'Longer sessions (optional)', body: 'If they have a cheaper price for 3 hours or a full day, add it here.' },
    ],
    doubts: [
      { q: 'PCs have different prices.', a: 'Tap “Gaming PCs” twice and give each a name, like “Normal PCs” and “Pro PCs”.' },
      { q: 'Per PC or per player?', a: 'Ask: “Is ₹80 for one PC, or for each person playing?” PS5s are usually per player.' },
      { q: 'They won’t tell me the price.', a: 'Leave it empty and go on. Never guess a price.' },
      { q: 'Pool, snooker, VR, racing?', a: 'Use “Add an activity” below the gaming setups.' },
      { q: 'I removed one by mistake.', a: 'Tap the same kind again and fill it in. It saves by itself.' },
    ],
  },
  photos: {
    title: 'Photos',
    tip: 'Ask the owner to WhatsApp you 3–4 photos: the place, and the PCs or consoles.',
    steps: [
      { target: '[data-check="photos"]', title: 'Add photos', body: 'Pick several photos at once from your gallery. On a computer you can drag them in, or copy one and press Ctrl+V.' },
    ],
    doubts: [
      { q: 'Can I use photos from Google or Instagram?', a: 'Only if the owner says yes. Then pick “Owner said we may use their Instagram/Google photo”.' },
      { q: 'Which is the cover photo?', a: 'The first photo is the cover. To change it, tap the star on the best photo of the place.' },
      { q: 'Do I set “where it came from” on every photo?', a: 'No. After adding, tap one answer in the yellow box and it is set for all of them.' },
      { q: 'The owner hasn’t sent photos yet.', a: 'You can still send the café for review. We remind you to ask again.' },
    ],
  },
  confirm: {
    title: 'Owner confirmation',
    tip: 'Special prices (weekends, memberships), and what the owner confirmed. Optional, but gamers trust “Verified” cafés more.',
    steps: [{ target: '#sec-confirm', title: 'What the owner confirmed', body: 'Weekend prices, memberships or day passes go here. Then tick what the owner said is right.' }],
    doubts: [
      { q: 'Is this needed to send?', a: 'No. It’s optional, but it helps the café get more bookings.' },
      { q: 'What goes in the price boxes here?', a: 'Special prices: weekends, mornings, memberships, day passes, group offers. Leave empty if they have none.' },
    ],
  },
  internal: {
    title: 'Owner details and private notes',
    tip: 'The owner’s name, email and phone, who runs the counter, and what you learned. Only you and your founder see this.',
    steps: [{ target: '#sec-internal', title: 'Owner details and private notes', body: 'Owner’s name and email, who runs the counter, whether they want bookings, and what they struggle with. Never shown to gamers.' }],
    doubts: [
      { q: 'Who sees these notes?', a: 'Only you and your founder. Never gamers or the café.' },
      { q: 'What must I never write?', a: 'Passwords, OTPs, card numbers, UPI PINs or bank details. KHEL-O blocks them anyway.' },
    ],
  },
  checklist: {
    title: 'The checklist',
    tip: 'Ticks are done, orange circles are still missing. Tap a circle to jump to the box.',
    steps: [{ target: '[data-tour="checklist"]', title: 'What’s missing', body: '“Basic” must be 100% before you can send. “Verified” and “Full” are a bonus.', tab: 'card' }],
    doubts: [
      { q: 'Basic, Verified, Full?', a: 'Basic: enough to show the café. Verified: photos plus the owner said it’s right. Full: your founder’s call with the owner.' },
      { q: 'Why can’t I tap Send?', a: 'Something in Basic is still missing. Look for orange circles.' },
    ],
  },
  send: {
    title: 'Sending for review',
    tip: 'When Basic is done, tap Send. Your founder checks it and puts it live.',
    steps: [{ target: '[data-testid="submit-bar"]', title: 'Send for review', body: 'It shows how many things are left. When it says “Ready to send”, tap the red button.', tab: 'work' }],
    doubts: [
      { q: 'What happens after I send?', a: 'Your founder checks it, usually within a day. If something needs fixing, it shows in red at the top of the café.' },
      { q: 'I need to change something after sending.', a: 'Tap “Pull it back to edit” at the top, change it, and send again.' },
    ],
  },
  cafes: {
    title: 'My cafés',
    tip: 'Every café given to you. Search, filter by stage, or add a café you found.',
    steps: [
      { target: '[data-tour="search"]', title: 'Find a café', body: 'Type a name, an area or a phone number.' },
      { target: '[data-tour="stages"]', title: 'Filter', body: 'Pick a stage to see only those cafés, like “Call back”.' },
      { target: '[data-tour="add-cafe"]', title: 'Found a new café?', body: 'Add it here. We check it isn’t already on KHEL-O.' },
      { target: '[data-tour="cafe-card"]', title: 'Open a café', body: 'Tap any café to call it and fill in its details.' },
    ],
    doubts: [
      { q: 'A café isn’t on my list.', a: 'Tap “Add café”. If someone already has it, we tell you who.' },
      { q: 'What do the coloured labels mean?', a: 'Where the café is: not called yet, waiting, interested, sent for review, or live.' },
    ],
  },
  followups: {
    title: 'Follow-ups',
    tip: 'Calls you promised to make, at the right time. Do the red “Overdue” ones first.',
    steps: [
      { target: '[data-tour="task"]', title: 'A follow-up', body: 'Which café, why, and when. Tap Open to go to the café and call.' },
      { target: '[data-tour="task-done"]', title: 'Done or later', body: 'Tap Done when it’s finished, or Tomorrow to move it to tomorrow.' },
    ],
    doubts: [
      { q: 'What does “Overdue” mean?', a: 'The time to call has passed. Call them first.' },
      { q: 'Where do follow-ups come from?', a: 'When you tap “Call back later”, or tap “Neutral” and pick when to call again, we add one for you.' },
    ],
  },
};
