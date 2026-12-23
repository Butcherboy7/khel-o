import { useQuery } from '@tanstack/react-query';
import { usePageLoaded } from '@/hooks/usePageLoaded';
import { getMyApplication } from '@/lib/api/ownerForm';
import { useAuthStore } from '@/store/authStore';

export const MY_APPLICATION = 'my-application';

/** Where this person's own café application stands. Asked of the server, so it is right on any phone they sign in on. */
export function useMyApplication(enabled = true) {
  const userId = useAuthStore((s) => s.user?.id);
  const loaded = usePageLoaded();
  return useQuery({
    queryKey: [MY_APPLICATION, userId],
    queryFn: getMyApplication,
    enabled: enabled && loaded && Boolean(userId),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

/** "Please add: Opening hours" -> "Opening hours", under a heading that already says it is needed. */
export const plainAsk = (m: string) => m.replace(/^Please add: /, '');
