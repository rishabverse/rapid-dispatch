import { useState } from 'react';
import { Dialog } from '../../components/Dialog';
import type { Notice } from '../../components/Notice';
import type { Booking } from '../../types/api';
import { useChangeStatus } from './mutations';
import { errorNotice } from './notices';

const REASONS = [
  'Family arranged own transport',
  'Duplicate of another booking',
  'Caller unreachable',
  'Other',
] as const;

/** The API stores at most 500 characters of reason. */
const MAX_REASON = 500;

/** Confirms a cancel and sends the optional reason, which is kept in the history. */
export function CancelDialog({
  booking,
  onClose,
  onNotice,
}: {
  booking: Booking;
  onClose: () => void;
  onNotice: (notice: Notice) => void;
}) {
  const [reason, setReason] = useState<(typeof REASONS)[number] | ''>('');
  const [details, setDetails] = useState('');
  const cancel = useChangeStatus();

  function submit() {
    const text = [reason === 'Other' ? '' : reason, details.trim()].filter(Boolean).join(': ');
    cancel.mutate(
      { id: booking.id, status: 'cancelled', reason: text.slice(0, MAX_REASON) || undefined },
      {
        onSuccess: () => {
          onNotice({
            kind: 'ok',
            title: 'Cancelled',
            text: `${booking.patientName}'s booking was cancelled${
              booking.ambulance ? `; ${booking.ambulance.vehicleNumber} is free again` : ''
            }.`,
          });
          onClose();
        },
        onError: (error) => {
          onNotice(errorNotice(error, booking));
          onClose();
        },
      },
    );
  }

  return (
    <Dialog
      title={`Cancel ${booking.patientName}'s booking?`}
      description={
        booking.ambulance
          ? `${booking.ambulance.vehicleNumber} (${booking.ambulance.type}) is on this call. Cancelling frees it for other calls straight away.`
          : 'No ambulance is assigned yet.'
      }
      onClose={onClose}
      busy={cancel.isPending}
      width={480}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={cancel.isPending}>
            Keep booking
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={submit}
            disabled={cancel.isPending}
          >
            {cancel.isPending ? 'Cancelling…' : 'Cancel booking'}
          </button>
        </>
      }
    >
      <fieldset className="choices">
        <legend className="field__label">
          Reason <span className="field__hint">optional, saved in the status history</span>
        </legend>
        {REASONS.map((r) => (
          <label key={r} className={`choice${reason === r ? ' choice--on' : ''}`}>
            <input
              type="radio"
              name="cancel-reason"
              checked={reason === r}
              onChange={() => setReason(r)}
            />
            {r}
          </label>
        ))}
      </fieldset>
      <label className="field">
        <span className="visually-hidden">Reason details</span>
        <textarea
          rows={2}
          value={details}
          maxLength={MAX_REASON}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Details (optional)"
        />
      </label>
    </Dialog>
  );
}
