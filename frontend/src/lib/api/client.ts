import axios, {
  type AxiosError,
  type AxiosInstance,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { captureException } from '@/lib/monitoring';
import { ApiError, type ApiFieldError } from './errors';
import { getPublicEnv } from '@/lib/runtimeEnv';

// Resolved fresh per request rather than captured once at module load — the
// window.__ENV__ injection script (see runtimeEnv.ts) races against this
// module's own script chunk on initial page load, so a value read here at
// import time can freeze on the 'http://localhost:8000' fallback for the
// whole page lifetime if this chunk happens to evaluate first.
function currentApiUrl(): string {
  return getPublicEnv('NEXT_PUBLIC_API_URL', 'http://localhost:8000');
}

export const apiClient: AxiosInstance = axios.create({
  headers: { 'Content-Type': 'application/json' },
  timeout: 15_000,
});

// ── Request Interceptor — Base URL + Token Injection ─────────────────────────

apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    config.baseURL = currentApiUrl();
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('accessToken');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } else if (process.env.DEV_GATE_USER && process.env.DEV_GATE_PASSWORD && !config.headers.Authorization) {
      // Server-side render on the gated dev site (see src/middleware.ts): the
      // page's own API calls go out through the public URL, so they pass the
      // gate with basic auth. Server-only env, never sent to the browser.
      config.headers.Authorization = `Basic ${btoa(`${process.env.DEV_GATE_USER}:${process.env.DEV_GATE_PASSWORD}`)}`;
    }
    return config;
  },
  (error: unknown) => Promise.reject(error),
);

// ── Response Interceptor — 401 Refresh Queue + Error Normalisation ───────────

let isRefreshing = false;
let pendingQueue: Array<{
  resolve: (token: string) => void;
  reject: (error: unknown) => void;
}> = [];

function flushQueue(error: unknown, token: string | null) {
  pendingQueue.forEach((p) => (error ? p.reject(error) : p.resolve(token!)));
  pendingQueue = [];
}

function clearAuthAndRedirect() {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
    window.location.href = '/login';
  }
}

function normaliseError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;

  const axiosErr = err as AxiosError<{
    error?: { code?: string; message?: string; details?: unknown };
    detail?: any;
  }>;

  if (axiosErr.isAxiosError && axiosErr.response) {
    const data = axiosErr.response.data;
    const code = data?.error?.code;
    let message = data?.error?.message ?? (typeof data?.detail === 'string' ? data?.detail : null);
    // VALIDATION_ERROR carries which field failed and why; keep it, and say it
    // instead of the bare "Request validation failed".
    const fieldErrors: ApiFieldError[] = Array.isArray(data?.error?.details)
      ? (data.error.details as Partial<ApiFieldError>[])
          .filter((d) => typeof d?.message === 'string')
          .map((d) => ({ field: d.field ?? '', message: d.message as string }))
      : [];
    if (code === 'VALIDATION_ERROR' && fieldErrors.length) {
      const label = (field: string) => field.replace(/ -> /g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
      message = fieldErrors.map((d) => (d.field ? `${label(d.field)}: ${d.message}` : d.message)).join(' · ');
    }

    if (!message && Array.isArray(data?.detail)) {
      const fieldErrs = data.detail.map((d: any) => {
        const fieldName = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : 'field';
        return `${fieldName}: ${d.msg}`;
      }).join(' | ');
      message = `Validation Error — ${fieldErrs}`;
    }

    if (!message) {
      message = 'An unexpected error occurred.';
    }

    return new ApiError(message, axiosErr.response.status, code, fieldErrors, data?.error?.details);
  }

  if (axiosErr.isAxiosError && !axiosErr.response) {
    return new ApiError('Network error — please check your connection.', 0, undefined);
  }

  return new ApiError('An unexpected error occurred.', 0, undefined);
}

apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,

  async (error: AxiosError<{ error?: { code?: string; message?: string } }>) => {
    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean; _role_retry?: boolean };

    const isAuthEndpoint =
      original?.url?.includes('/auth/login') ||
      original?.url?.includes('/auth/register') ||
      original?.url?.includes('/auth/refresh') ||
      // The café details form answers an anonymous "send" with 401 SIGN_IN_TO_SUBMIT; the page shows its own sign-in
      // sheet, so this must not be treated as an expired session (which would bounce the owner to /login and lose the place).
      (!!original?.url?.includes('/owner-form/') && typeof window !== 'undefined' && !localStorage.getItem('accessToken'));

    // Handle 403 Forbidden - auto-refetch /auth/me once and retry
    if (error.response?.status === 403 && !original?._role_retry && !isAuthEndpoint && typeof window !== 'undefined') {
      if (original) original._role_retry = true;
      
      try {
        const currentToken = localStorage.getItem('accessToken');
        if (currentToken) {
          const meRes = await axios.get<{ success: boolean; data: { user: any } }>(
            `${currentApiUrl()}/api/v1/auth/me`,
            { headers: { Authorization: `Bearer ${currentToken}` } }
          );
          
          if (meRes.data?.data?.user) {
            const freshUser = meRes.data.data.user;
            localStorage.setItem('user', JSON.stringify(freshUser));
            
            if (freshUser.roles) {
              localStorage.setItem('roles', JSON.stringify(freshUser.roles));
              
              const currentActiveRole = localStorage.getItem('activeRole');
              if (currentActiveRole && !freshUser.roles.includes(currentActiveRole)) {
                const newActiveRole = freshUser.roles[0] || 'gamer';
                localStorage.setItem('activeRole', newActiveRole);
                console.warn(`activeRole "${currentActiveRole}" revoked, falling back to "${newActiveRole}"`);
              }
            }
            
            return original ? apiClient(original) : Promise.reject(normaliseError(error));
          }
        }
      } catch (roleRefreshError) {
        captureException(roleRefreshError, { tags: { location: 'client-interceptor-403-role-refresh' } });
      }
    }

    if (error.response?.status === 401 && !original?._retry && !isAuthEndpoint) {
      if (isRefreshing) {
        return new Promise<AxiosResponse>((resolve, reject) => {
          pendingQueue.push({
            resolve: (token) => {
              if (original) {
                original.headers.Authorization = `Bearer ${token}`;
                resolve(apiClient(original));
              }
            },
            reject,
          });
        });
      }

      if (original) original._retry = true;
      isRefreshing = true;

      const refreshToken =
        typeof window !== 'undefined' ? localStorage.getItem('refreshToken') : null;

      if (!refreshToken) {
        clearAuthAndRedirect();
        return Promise.reject(normaliseError(error));
      }

      try {
        const res = await axios.post<{ success: boolean; data: { accessToken: string; refreshToken: string } }>(
          `${currentApiUrl()}/api/v1/auth/refresh`,
          { refreshToken },
        );

        const newAccess = res.data.data.accessToken;
        const newRefresh = res.data.data.refreshToken;

        localStorage.setItem('accessToken', newAccess);
        // Guard against a response that omits refreshToken — blindly storing
        // it previously wrote the literal string "undefined" into localStorage,
        // corrupting the refresh token and forcing a logout on next use.
        if (newRefresh) {
          localStorage.setItem('refreshToken', newRefresh);
        }
        apiClient.defaults.headers.common.Authorization = `Bearer ${newAccess}`;

        // Update user object after role upgrade
        try {
          const userRes = await axios.get<{ success: boolean; data: { user: any } }>(
            `${currentApiUrl()}/api/v1/auth/me`,
            { headers: { Authorization: `Bearer ${newAccess}` } }
          );
          if (userRes.data?.data?.user) {
            localStorage.setItem('user', JSON.stringify(userRes.data.data.user));
          }
        } catch (userFetchError) {
          captureException(userFetchError, { tags: { location: 'client-interceptor-post-refresh-me' } });
        }

        flushQueue(null, newAccess);
        if (original) original.headers.Authorization = `Bearer ${newAccess}`;
        return original ? apiClient(original) : Promise.reject(normaliseError(error));
      } catch (refreshError) {
        flushQueue(refreshError, null);
        clearAuthAndRedirect();
        return Promise.reject(normaliseError(refreshError));
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(normaliseError(error));
  },
);

/**
 * Typed API helper. Calls fn(), extracts res.data.data, returns typed T.
 * All API functions use this wrapper — callers receive unwrapped data directly.
 */
export async function call<T>(
  fn: () => Promise<AxiosResponse<{ success: boolean; data: T }>>,
): Promise<T> {
  const res = await fn();
  return res.data.data;
}

export { currentApiUrl as getApiUrl };
