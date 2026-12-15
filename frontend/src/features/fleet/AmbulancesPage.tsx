import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { PriorityBadge, StatusPill } from '../../components/Badges';
import { ConnectionBanner } from '../../components/ConnectionBanner';
import { formatCoords, shortId } from '../../lib/format';
import type { Ambulance, Booking } from '../../types/api';
import { useActiveBookings, useAmbulances } from '../board/queries';
import '../board/board.css';
import './fleet.css';

type StatusFilter = 'all' | 'available' | 'busy';
type TypeFilter = 'all' | 'ALS' | 'BLS';

/**
 * GET /ambulances as a table (F-22). The fleet is small (12), so filtering
 * happens here; the busy rows name their booking from the board's own
 * active-bookings query, which the cache shares, so no extra request.
 */
export function AmbulancesPage() {
  const [status, setStatus] = useState<StatusFilter>('all');
  const [type, setType] = useState<TypeFilter>('all');
  const fleet = useAmbulances();
  const active = useActiveBookings();

  const all = fleet.data?.data;
  const bookingsById = new Map<string, Booking>((active.data?.data ?? []).map((b) => [b.id, b]));
  const free = all?.filter((a) => a.status === 'available');
  const count = (pred: (a: Ambulance) => boolean) => all?.filter(pred).length ?? 0;
  const rows = all?.filter(
    (a) => (status === 'all' || a.status === status) && (type === 'all' || a.type === type),
  );

  return (
    <main className="page">
      <div>
        <h1 className="page__title">Ambulances</h1>
        <p className="page__lead">
          {all
            ? `${all.length} vehicles across Hyderabad · ${free!.length} available (${
                free!.filter((a) => a.type === 'ALS').length
              } ALS)`
            : 'Loading the fleet…'}
        </p>
      </div>

      <div className="filters">
        <div className="chips" role="group" aria-label="Status">
          <Chip on={status === 'all'} onClick={() => setStatus('all')}>
            All {all?.length ?? ''}
          </Chip>
          <Chip on={status === 'available'} onClick={() => setStatus('available')}>
            Available {count((a) => a.status === 'available')}
          </Chip>
          <Chip on={status === 'busy'} onClick={() => setStatus('busy')}>
            Busy {count((a) => a.status === 'busy')}
          </Chip>
        </div>
        <span className="filters__divider" aria-hidden="true" />
        <div className="chips" role="group" aria-label="Type">
          <Chip on={type === 'all'} onClick={() => setType('all')}>
            ALS + BLS
          </Chip>
          <Chip on={type === 'ALS'} onClick={() => setType('ALS')}>
            ALS only
          </Chip>
          <Chip on={type === 'BLS'} onClick={() => setType('BLS')}>
            BLS only
          </Chip>
        </div>
      </div>

      <ConnectionBanner query={fleet} what="The fleet" />

      <div className="table-wrap">
        <table className="t" aria-busy={!rows}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '16%' }}>
                Vehicle
              </th>
              <th scope="col" style={{ width: '9%' }}>
                Type
              </th>
              <th scope="col" style={{ width: '12%' }}>
                Status
              </th>
              <th scope="col" style={{ width: '16%' }}>
                Base area
              </th>
              <th scope="col" style={{ width: '17%' }}>
                Location
              </th>
              <th scope="col" style={{ width: '30%' }}>
                Booking
              </th>
            </tr>
          </thead>
          <tbody>
            {!rows
              ? [0, 1, 2, 3].map((i) => (
                  <tr key={i}>
                    {[0, 1, 2, 3, 4, 5].map((j) => (
                      <td key={j}>
                        <div
                          className="sk"
                          style={{ height: 14, width: j === 5 ? '70%' : '60%' }}
                        />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((a) => (
                  <tr key={a.id}>
                    <th scope="row" className="mono t__vehicle">
                      {a.vehicleNumber}
                    </th>
                    <td>{a.type === 'ALS' ? <strong>ALS</strong> : 'BLS'}</td>
                    <td>
                      <span className={`state state--${a.status}`}>
                        {a.status === 'available' ? 'Available' : 'Busy'}
                      </span>
                    </td>
                    <td>{a.baseArea ?? '—'}</td>
                    <td title={formatCoords(a.location)}>Near {a.locationArea}</td>
                    <td>
                      <BookingCell id={a.currentBookingId} booking={bookingsById} />
                    </td>
                  </tr>
                ))}
            {rows && rows.length === 0 && (
              <tr>
                <td colSpan={6} className="t__empty">
                  No ambulances match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="page__foot">
        A unit's location is its base until it completes a trip, then the hospital it delivered to.
      </p>
    </main>
  );
}

/**
 * The trip a busy unit is on: who, how urgent, where it stands, and a
 * Details link to the booking page (like the board's cards).
 */
function BookingCell({ id, booking }: { id: string | null; booking: Map<string, Booking> }) {
  if (!id) return <span className="t__muted">—</span>;
  const b = booking.get(id);
  return (
    <span className="t__booking">
      {b ? (
        <>
          <span className="t__patient">{b.patientName}</span>
          <PriorityBadge priority={b.priority} />
          <StatusPill status={b.status} />
        </>
      ) : (
        <span className="t__muted">Booking {shortId(id)}</span>
      )}
      <Link
        to={`/bookings/${id}`}
        className="card__details"
        aria-label={`Details for ${b ? b.patientName : `booking ${shortId(id)}`}`}
        title={`Booking ${shortId(id)}`}
      >
        Details →
      </Link>
    </span>
  );
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`chip${on ? ' chip--on' : ''}`}
      aria-pressed={on}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
