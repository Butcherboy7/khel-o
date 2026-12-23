/** wa.me wants 91XXXXXXXXXX: drop spaces, +, and a leading 0. */
export function waNumber(phone: string): string {
  const d = phone.replace(/\D/g, '').replace(/^0+/, '');
  return d.length === 10 ? `91${d}` : d;
}
