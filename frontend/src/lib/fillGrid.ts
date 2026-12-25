/**
 * Three cards a row on a wide screen, with no lonely card or empty box at the end: a leftover one or two become
 * rows of two wider cards. Use with `md:grid-cols-6`.
 */
export function fillSpan(i: number, n: number): string {
  const wide = n % 3 === 1 ? (n === 1 ? 0 : 4) : n % 3 === 2 ? 2 : 0;
  if (n === 1) return 'md:col-span-6';
  return i >= n - wide ? 'md:col-span-3' : 'md:col-span-2';
}
