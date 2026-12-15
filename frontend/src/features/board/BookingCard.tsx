import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { AmbulanceIcon, PriorityBadge } from '../../components/Badges';
import { formatAgo, formatCoords, formatPhone, minutesSince, shortId } from '../../lib/format';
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

  return (
    <article
      className={`card${b.priority === 'critical' ? ' card--critical' : ''}`}
      aria-label={`${b.patientName}, ${b.priority}`}
    >
      <div className="card__top">
        <PriorityBadge priority={b.priority} />
        <Link to={`/bookings/${b.id}`} className="mono card__id">
          {shortId(b.id)}
        </Link>
        <span className="card__age">{formatAgo(minutesSince(b.createdAt, now))}</span>
      </div>
      <div>
        <div className="card__name">{b.patientName}</div>
        <div className="mono card__phone">{formatPhone(b.phone)}</div>
      </div>
      <div className="card__route">
        Pickup: <span className="mono">{formatCoords(b.pickup)}</span>
        <br />
        To: {b.hospital.name}
      </div>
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
