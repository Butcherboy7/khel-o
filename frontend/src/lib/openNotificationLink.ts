import { markRoleSwitch, useAuthStore } from '@/store/authStore';

type Router = { push: (href: string) => void };

/**
 * Opens the page a notification points at. An admin alert tapped while the account is in Gamer mode used to bounce
 * straight back to the customer home (the admin area only lets an admin-mode token in), so it looked like nothing
 * happened. Switch into the mode the link needs first, then go.
 */
export async function openNotificationLink(router: Router, link: string): Promise<void> {
  const need = link.startsWith('/admin') ? 'admin' : null;
  const { user, activeRole, switchActiveRole } = useAuthStore.getState();
  if (need && activeRole !== need && (user?.roles ?? []).includes(need as never)) {
    markRoleSwitch();
    try {
      await switchActiveRole(need);
    } catch {
      /* fall through: the guard will explain */
    }
  }
  router.push(link);
}
