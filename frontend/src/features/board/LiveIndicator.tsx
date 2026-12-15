import { useNow } from '../../lib/hooks';
import { useActiveBookings } from './queries';

/**
 * "Live · refreshed 3 s ago" in the top bar. Shares the board's unfiltered
 * query (same key), so it adds no requests of its own.
 */
export function LiveIndicator() {
  const { dataUpdatedAt, isError, data } = useActiveBookings();
  const now = useNow(1000);
  const seconds = dataUpdatedAt ? Math.max(0, Math.round((now - dataUpdatedAt) / 1000)) : null;
  const down = isError;

  return (
    <span className={`live${down ? ' live--down' : ''}`} role="status" aria-live="polite">
      <span className="live__dot" aria-hidden="true" />
      {down
        ? 'Connection lost'
        : !data || seconds === null
          ? 'Connecting…'
          : `Live · refreshed ${seconds} s ago`}
    </span>
  );
}
