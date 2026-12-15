import { Link } from 'react-router';
import type { PossibleDuplicate } from '../../api/bookings';
import { StatusPill } from '../../components/Badges';
import { Dialog } from '../../components/Dialog';
import { formatAgo, minutesSince, shortId } from '../../lib/format';
import { useNow } from '../../lib/hooks';

/**
 * 409 POSSIBLE_DUPLICATE: the same phone already has an active booking within
 * 200 m. The dispatcher either opens that booking or confirms a new incident.
 */
export function DuplicateDialog({
  phone,
  duplicates,
  busy,
  onBack,
  onConfirm,
  onOpen,
}: {
  phone: string;
  duplicates: PossibleDuplicate[];
  busy: boolean;
  onBack: () => void;
  onConfirm: () => void;
  onOpen: () => void;
}) {
  const now = useNow();
  const nearest = duplicates[0];
  return (
    <Dialog
      title="This may be the same emergency"
      description={
        nearest
          ? `${phone} already has ${duplicates.length === 1 ? 'an active booking' : `${duplicates.length} active bookings`} ${nearest.distanceMeters} m from this pickup.`
          : `${phone} already has an active booking near this pickup.`
      }
      onClose={onBack}
      busy={busy}
      width={560}
      footer={
        <>
          <button type="button" className="btn" onClick={onBack} disabled={busy}>
            Back to form
          </button>
          <button type="button" className="btn" onClick={onConfirm} disabled={busy}>
            {busy ? 'Creating…' : 'Create anyway'}
          </button>
          {nearest && (
            <Link to={`/bookings/${nearest.id}`} className="btn btn--dark" onClick={onOpen}>
              View existing booking
            </Link>
          )}
        </>
      }
    >
      <ul className="dup-list">
        {duplicates.map((d) => (
          <li key={d.id} className="dup">
            <div className="dup__top">
              <StatusPill status={d.status} />
              <span className="mono">{shortId(d.id)}</span>
              <span className="dup__age">{formatAgo(minutesSince(d.createdAt, now))}</span>
            </div>
            <div className="dup__name">{d.patientName}</div>
            <div className="dup__meta">{d.distanceMeters} m from the new pickup</div>
          </li>
        ))}
      </ul>
      <p className="dialog__note">
        Create a new booking only for a different patient or a separate incident at the same place.
      </p>
    </Dialog>
  );
}
