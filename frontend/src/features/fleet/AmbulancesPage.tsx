import { useState } from 'react';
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

const STATUS_CHIP: Record<StatusFilter, string> = {
  all: 'All',
  available: 'Available',
  busy: 'Busy',
};
const TYPE_CHIP: Record<TypeFilter, string> = {
  all: 'ALS + BLS',
  ALS: 'ALS only',
  BLS: 'BLS only',
};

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
  const matches = (a: Ambulance, s: StatusFilter, t: TypeFilter) =>
    (s === 'all' || a.status === s) && (t === 'all' || a.type === t);
  /** What a chip would show if clicked, given the other filter (undefined while loading). */
  const count = (s: StatusFilter, t: TypeFilter) => all?.filter((a) => matches(a, s, t)).length;
  const rows = all?.filter((a) => matches(a, status, type));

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
          {(['all', 'available', 'busy'] as const).map((s) => (
            <Chip
              key={s}
              on={status === s}
              onClick={() => setStatus(s)}
              count={count(s, type)}
              label={STATUS_CHIP[s]}
            />
          ))}
        </div>
        <span className="filters__divider" aria-hidden="true" />
        <div className="chips" role="group" aria-label="Type">
          {(['all', 'ALS', 'BLS'] as const).map((t) => (
            <Chip
              key={t}
              on={type === t}
              onClick={() => setType(t)}
              count={count(status, t)}
              label={TYPE_CHIP[t]}
            />
          ))}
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

/** A filter chip with its count in a small pill; read out as "Available (2)". */
function Chip({
  on,
  onClick,
  count,
  label,
}: {
  on: boolean;
  onClick: () => void;
  count: number | undefined;
  label: string;
}) {
  return (
    <button
      type="button"
      className={`chip chip--counted${on ? ' chip--on' : ''}`}
      aria-pressed={on}
      aria-label={count === undefined ? label : `${label} (${count})`}
      onClick={onClick}
    >
      {label}
      {count !== undefined && <span className="chip__count">{count}</span>}
    </button>
  );
}
