/** The café details form this phone is filling, so the owner can look around KHEL-O and come straight back to the same step. */
export interface OpenOwnerForm { token: string; name: string; step: string; n: number; of: number; at: number }
const KEY = 'khelo_owner_form';
const KEEP_MS = 14 * 24 * 60 * 60 * 1000;

export function readOwnerForm(): OpenOwnerForm | null {
  try {
    const f = JSON.parse(localStorage.getItem(KEY) ?? 'null') as OpenOwnerForm | null;
    return f && f.token && Date.now() - f.at < KEEP_MS ? f : null;
  } catch { return null; }
}
export function rememberOwnerForm(f: Omit<OpenOwnerForm, 'at'>): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...f, at: Date.now() })); } catch { /* private window: the browser's Back button still works */ }
}
export function forgetOwnerForm(token?: string): void {
  try { if (!token || readOwnerForm()?.token === token) localStorage.removeItem(KEY); } catch { /* nothing kept */ }
}
