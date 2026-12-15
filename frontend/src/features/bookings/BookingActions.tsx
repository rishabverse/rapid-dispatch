import type { Notice } from '../../components/Notice';
import { ACTION_LABEL, isCancellable, NEXT_STATUS } from '../../lib/status';
import type { Booking } from '../../types/api';
import { useAssignBooking, useChangeStatus } from './mutations';
import { assignedNotice, errorNotice } from './notices';

/**
 * The button row on a card: the one next step for the booking's status, plus
 * Cancel while it is still cancellable. Buttons are disabled while a request
 * is in flight (no double submit) and while the API is unreachable.
 */
export function BookingActions({
  booking,
  variant = 'card',
  disabled = false,
  onNotice,
  onCancel,
}: {
  booking: Booking;
  /** 'page': full-size buttons for the detail page header. */
  variant?: 'card' | 'page';
  disabled?: boolean;
  onNotice: (notice: Notice) => void;
  onCancel: (booking: Booking) => void;
}) {
  const assign = useAssignBooking();
  const change = useChangeStatus();
  const busy = assign.isPending || change.isPending;
  const next = NEXT_STATUS[booking.status];
  const label = ACTION_LABEL[booking.status];

  function run() {
    if (booking.status === 'requested') {
      assign.mutate(booking.id, {
        onSuccess: (result) => onNotice(assignedNotice(result)),
        onError: (error) => onNotice(errorNotice(error, booking)),
      });
    } else if (next) {
      change.mutate(
        { id: booking.id, status: next },
        { onError: (error) => onNotice(errorNotice(error, booking)) },
      );
    }
  }

  if (!label) return null;
  return (
    <div className={`card__actions${variant === 'page' ? ' card__actions--page' : ''}`}>
      <button
        type="button"
        className={`card__btn${booking.status === 'requested' ? ' card__btn--assign' : ''}`}
        onClick={run}
        disabled={disabled || busy}
        aria-busy={busy}
      >
        {busy
          ? booking.status === 'requested'
            ? 'Assigning…'
            : 'Saving…'
          : variant === 'page' && booking.status !== 'requested'
            ? `${label} →`
            : label}
      </button>
      {isCancellable(booking.status) && (
        <button
          type="button"
          className="card__btn card__btn--ghost"
          onClick={() => onCancel(booking)}
          disabled={disabled || busy}
        >
          {variant === 'page' ? 'Cancel booking' : 'Cancel'}
        </button>
      )}
    </div>
  );
}
