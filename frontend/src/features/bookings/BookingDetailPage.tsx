import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router';
import { getBooking } from '../../api/bookings';
import { ApiError } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';
import { POLL_MS } from '../../app/queryClient';
import { AmbulanceIcon, PriorityBadge, StatusPill } from '../../components/Badges';
import { NoticeBar, type Notice } from '../../components/Notice';
import { formatCoords, formatDateTime, formatPhone, formatTime, shortId } from '../../lib/format';
import { PRIORITY_LABEL, STATUS_LABEL } from '../../lib/status';
import type { BookingDetail, StatusHistoryEntry } from '../../types/api';
import type { BookingStatus } from '../../types/enums';
import { BookingActions } from './BookingActions';
import { CancelDialog } from './CancelDialog';
import './bookings.css';
import './detail.css';

const TRIP: BookingStatus[] = [
  'requested',
  'assigned',
  'en_route',
  'at_pickup',
  'to_hospital',
  'completed',
];

const STEP_NOTE: Partial<Record<BookingStatus, string>> = {
  to_hospital: 'cancelling is blocked from here',
  completed: 'ambulance freed',
};

export function BookingDetailPage() {
  const { id = '' } = useParams();
  const [notice, setNotice] = useState<Notice | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const [cancelling, setCancelling] = useState(false);
  const query = useQuery({
    queryKey: queryKeys.booking(id),
    queryFn: ({ signal }) => getBooking(id, signal),
    refetchInterval: (q) =>
      q.state.data && ['completed', 'cancelled'].includes(q.state.data.status) ? false : POLL_MS,
  });

  if (query.isError && !query.data) {
    const err = query.error;
    const missing = err instanceof ApiError && (err.status === 404 || err.code === 'INVALID_ID');
    return (
      <main className="page page--narrow">
        <Link to="/" className="back">
          ← Back to board
        </Link>
        <h1 className="page__title">{missing ? 'Booking not found' : 'Could not load booking'}</h1>
        <p className="page__lead">{missing ? `There is no booking with id ${id}.` : err.message}</p>
      </main>
    );
  }

  const b = query.data;
  return (
    <main className="page page--narrow">
      <Link to="/" className="back">
        ← Back to board
      </Link>
      {!b ? (
        <div aria-busy="true" aria-label="Loading booking" className="detail-skeleton">
          <div className="sk" style={{ width: 280, height: 34 }} />
          <div className="sk" style={{ width: '100%', height: 320 }} />
        </div>
      ) : (
        <>
          <div className="detail-head">
            <h1 className="page__title">{b.patientName}</h1>
            <span className="mono detail-head__id">#{shortId(b.id)}</span>
            <PriorityBadge priority={b.priority} />
            <StatusPill status={b.status} />
            <div className="detail-head__spacer" />
            <BookingActions
              booking={b}
              variant="page"
              disabled={query.isError}
              onNotice={setNotice}
              onCancel={() => setCancelling(true)}
            />
          </div>

          {notice && <NoticeBar notice={notice} onDismiss={dismissNotice} />}

          <div className="detail-grid">
            <section className="panel detail-main" aria-labelledby="history-title">
              <h2 id="history-title" className="panel__title">
                Status history
              </h2>
              <Timeline booking={b} />
            </section>
            <aside className="detail-side">
              <AmbulancePanel booking={b} />
              <section className="panel" aria-labelledby="booking-title">
                <h2 id="booking-title" className="panel__title">
                  Booking
                </h2>
                <dl className="facts">
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${b.phone}`} className="mono">
                      {formatPhone(b.phone)}
                    </a>
                  </dd>
                  <dt>Pickup</dt>
                  <dd>
                    <span className="mono">{formatCoords(b.pickup)}</span> ·{' '}
                    <a
                      href={`https://maps.google.com/?q=${b.pickup.latitude},${b.pickup.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Map
                    </a>
                  </dd>
                  <dt>Hospital</dt>
                  <dd>{b.hospital.name}</dd>
                  <dt>Priority</dt>
                  <dd>{PRIORITY_LABEL[b.priority]}</dd>
                  <dt>Created</dt>
                  <dd>{formatDateTime(b.createdAt)}</dd>
                  {b.notes && (
                    <>
                      <dt>Notes</dt>
                      <dd>{b.notes}</dd>
                    </>
                  )}
                </dl>
              </section>
            </aside>
          </div>

          {cancelling && (
            <CancelDialog booking={b} onClose={() => setCancelling(false)} onNotice={setNotice} />
          )}
        </>
      )}
    </main>
  );
}

function AmbulancePanel({ booking: b }: { booking: BookingDetail }) {
  return (
    <section className="panel" aria-labelledby="amb-title">
      <h2 id="amb-title" className="panel__title">
        Assigned ambulance
      </h2>
      {b.ambulance ? (
        <>
          <div className="amb">
            <span className="amb__icon">
              <AmbulanceIcon size={24} color="#B42318" />
            </span>
            <div>
              <div className="mono amb__number">{b.ambulance.vehicleNumber}</div>
              <div className="amb__type">
                {b.ambulance.type === 'ALS'
                  ? 'ALS · advanced life support'
                  : 'BLS · basic life support'}
              </div>
            </div>
          </div>
          <div className="stats">
            <div className="stat">
              <div className="stat__label">Distance at assign</div>
              <div className="stat__value">{b.distanceKm ?? '—'} km</div>
            </div>
            <div className="stat">
              <div className="stat__label">ETA (road estimate)</div>
              <div className="stat__value">{b.etaMinutes ?? '—'} min</div>
            </div>
          </div>
        </>
      ) : (
        <p className="panel__empty">
          {b.status === 'cancelled' ? 'None: cancelled before assignment.' : 'Not assigned yet.'}
        </p>
      )}
    </section>
  );
}

/** Steps reached come from the history; the rest of the trip is shown greyed out. */
function Timeline({ booking: b }: { booking: BookingDetail }) {
  const reached = new Map<BookingStatus, StatusHistoryEntry>();
  for (const entry of b.history) reached.set(entry.toStatus, entry);
  const requestedAt = reached.get('requested')?.changedAt;

  const steps: BookingStatus[] =
    b.status === 'cancelled'
      ? [...b.history.map((h) => h.toStatus).filter((s) => s !== 'cancelled'), 'cancelled']
      : TRIP;

  return (
    <ol className="timeline">
      {steps.map((status, i) => {
        const entry = reached.get(status);
        const current = status === b.status;
        const state = current ? 'current' : entry ? 'done' : 'todo';
        return (
          <li key={status} className={`step step--${state} step--${status}`}>
            <div className="step__rail" aria-hidden="true">
              <span className="step__dot" />
              {i < steps.length - 1 && <span className="step__line" />}
            </div>
            <div className="step__body">
              <div className="step__title">
                {STATUS_LABEL[status]} <span className="mono step__key">{status}</span>
                {current && <span className="visually-hidden"> (current)</span>}
              </div>
              <div className="step__meta">
                {entry ? describe(entry, b, requestedAt) : STEP_NOTE[status]}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function describe(entry: StatusHistoryEntry, b: BookingDetail, requestedAt?: string): string {
  const parts = [
    entry.toStatus === 'requested' ? formatDateTime(entry.changedAt) : formatTime(entry.changedAt),
  ];
  if (entry.toStatus === 'assigned' && b.ambulance) {
    parts.push(`${b.ambulance.vehicleNumber} (${b.ambulance.type}), ${b.distanceKm} km away`);
    if (requestedAt) parts.push(`${secondsBetween(requestedAt, entry.changedAt)} after request`);
  }
  if (entry.toStatus === 'at_pickup' && requestedAt) {
    parts.push(`${secondsBetween(requestedAt, entry.changedAt)} after request`);
  }
  if (entry.reason) parts.push(`reason: ${entry.reason}`);
  return parts.join(' · ');
}

function secondsBetween(fromIso: string, toIso: string): string {
  const s = Math.max(0, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
