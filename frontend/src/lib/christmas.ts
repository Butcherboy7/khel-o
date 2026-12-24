/** 24 December to 1 January, India time. */
export function isChristmas(now: Date = new Date()): boolean {
  const [month, day] = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', month: 'numeric', day: 'numeric' }).format(now).split('/').map(Number);
  return (month === 12 && day >= 24) || (month === 1 && day === 1);
}
