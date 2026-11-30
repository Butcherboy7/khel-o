import { apiClient, call } from './client';

export interface InboxItem {
  title: string;
  subtitle: string;
  at: string | null;
  href: string;
}
export interface InboxGroup {
  key: string;
  label: string;
  hint: string;
  count: number;
  href: string;
  items: InboxItem[];
}
export interface AdminInbox {
  total: number;
  groups: InboxGroup[];
}

/** Everything waiting on the admin, grouped by type. See backend app/api/v1/admin_inbox.py. */
export const getAdminInbox = (): Promise<AdminInbox> => call<AdminInbox>(() => apiClient.get('/api/v1/admin/inbox'));
