import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';

/** How often the board and fleet refresh (scoping doc: polling, no websockets). */
export const POLL_MS = 3000;

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // A 4xx will not fix itself by retrying; network blips might.
        retry: (failures, error) =>
          failures < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
        refetchOnWindowFocus: true,
        staleTime: 1000,
      },
      mutations: { retry: false },
    },
  });
}
