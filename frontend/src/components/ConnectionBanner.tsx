import { ApiError } from '../api/client';
import { formatTime } from '../lib/format';

/**
 * Shown while a polled query keeps failing: what failed, how old the data on
 * screen is, and a manual retry. Renders nothing while the query is healthy.
 */
export function ConnectionBanner({
  query,
  what,
}: {
  query: {
    isError: boolean;
    error: unknown;
    data: unknown;
    dataUpdatedAt: number;
    refetch: () => unknown;
  };
  /** e.g. "The board", "The fleet". */
  what: string;
}) {
  if (!query.isError) return null;
  const offline = query.error instanceof ApiError && query.error.isNetworkError;
  return (
    <div className="banner banner--down" role="alert">
      <span className="banner__title">
        {offline ? 'Connection lost.' : `${what} could not be refreshed.`}
      </span>
      <span className="banner__text">
        {query.data
          ? `Showing data from ${formatTime(query.dataUpdatedAt)}. Retrying every 3 s; actions are paused.`
          : 'Retrying every 3 s.'}
        {!offline && query.error instanceof Error && ` (${query.error.message})`}
      </span>
      <button type="button" className="banner__btn" onClick={() => void query.refetch()}>
        Retry now
      </button>
    </div>
  );
}
