/** Where an account works, from the roles the server returned: admins the Admin Panel, café owners and staff the Owner
 *  Portal, interns the Intern Desk. Null for a plain gamer. */
export function workHome(roles: readonly string[] | undefined): { role: 'admin' | 'cafe_owner' | 'staff' | 'intern'; route: string } | null {
  const has = (r: string) => (roles ?? []).includes(r);
  if (has('admin')) return { role: 'admin', route: '/admin' };
  if (has('cafe_owner')) return { role: 'cafe_owner', route: '/owner/dashboard' };
  if (has('staff')) return { role: 'staff', route: '/owner/dashboard' };
  if (has('intern')) return { role: 'intern', route: '/intern' };
  return null;
}

/** An intern's sign-in always opens the Intern Desk (or the desk page they asked for), whatever page they were on.
 *  Null when this account isn't an intern first. */
export function internLanding(roles: readonly string[] | undefined, asked: string | null | undefined): string | null {
  if (workHome(roles)?.role !== 'intern') return null;
  return asked && /^\/intern([/?#]|$)/.test(asked) ? asked : '/intern';
}
