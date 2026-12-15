import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { AmbulanceIcon, PriorityBadge } from '../../components/Badges';
import { formatAgo, formatPhone, minutesSince, shortId } from '../../lib/format';
import { waitState } from '../../lib/wait';
import type { Booking } from '../../types/api';

/** One booking on the board. `actions` is the button row (see BookingActions). */
export function BookingCard({
  booking,
  now,
  actions,
}: {
  booking: Booking;
  now: number;
  actions?: ReactNode;
}) {
  const b = booking;
  const showEta = b.etaMinutes !== null && (b.status === 'assigned' || b.status === 'en_route');
  const wait = waitState(b, now);

  return (
    <article
      className={`card${b.priority === 'critical' ? ' card--critical' : ''}${
        wait?.overdue ? ' card--overdue' : ''
      }`}
      aria-label={`${b.patientName}, ${b.priority}`}
    >
      <div className="card__top">
        <PriorityBadge priority={b.priority} />
        <Link
          to={`/bookings/${b.id}`}
          className="card__details"
          aria-label={`Details for ${b.patientName}`}
          title={`Booking ${shortId(b.id)}`}
        >
          Details
        </Link>
        <span className="card__age">{formatAgo(minutesSince(b.createdAt, now))}</span>
      </div>
      <div>
        <div className="card__name">{b.patientName}</div>
        <div className="mono card__phone">{formatPhone(b.phone)}</div>
      </div>
      <div className="card__route">
        Pickup: Near {b.pickupArea}
        {b.pickupAddress && <> · {b.pickupAddress}</>}
        <br />
        To: {b.hospital.name}
      </div>
      {wait && (wait.overdue || b.noAmbulanceSince) && (
        <div className={`card__wait${wait.overdue ? ' card__wait--over' : ''}`}>
          {wait.overdue && (
            <strong>
              Waiting {wait.minutes} min · over {wait.target} min target
            </strong>
          )}
          {b.noAmbulanceSince && <span>No ambulance free · auto-assigns when one frees up</span>}
        </div>
      )}
      {b.ambulance && (
        <div className="card__amb">
          <AmbulanceIcon color="#344054" />
          <span className="mono">{b.ambulance.vehicleNumber}</span>
          <strong>{b.ambulance.type}</strong>
          {showEta && <span className="card__eta">ETA {b.etaMinutes} min</span>}
        </div>
      )}
      {actions}
    </article>
  );
}
