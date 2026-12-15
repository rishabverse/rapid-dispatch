import { useState } from 'react';
import { ApiError } from '../../api/client';
import { formatTime } from '../../lib/format';
import { useDebounced, useNow } from '../../lib/hooks';
import { BOARD_COLUMNS, STATUS_LABEL } from '../../lib/status';
import type { Booking } from '../../types/api';
import type { BookingPriority } from '../../types/enums';
import { BookingCard } from './BookingCard';
import { KpiStrip } from './KpiStrip';
import { BOARD_PAGE_SIZE, useActiveBookings, useAmbulances } from './queries';
import './board.css';

type PriorityFilter = BookingPriority | 'all';
const PRIORITY_FILTERS: { value: PriorityFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'critical', label: 'Critical' },
  { value: 'urgent', label: 'Urgent' },
  { value: 'normal', label: 'Normal' },
];

export function BoardPage() {
  const [priority, setPriority] = useState<PriorityFilter>('all');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 300);
  const filtered = priority !== 'all' || q !== '';
  const now = useNow();

  // Unfiltered board: KPIs, live dot, connection state. Same key as LiveIndicator.
  const all = useActiveBookings();
  // What the columns show; the same query as `all` when no filter is set.
  const shown = useActiveBookings({
    priority: priority === 'all' ? undefined : [priority],
    q: q || undefined,
  });
  const ambulances = useAmbulances();

  const offline = all.isError && all.error instanceof ApiError && all.error.isNetworkError;
  const bookings = shown.data?.data;
  const total = all.data?.pagination.total;

  return (
    <main className="page">
      <KpiStrip bookings={all.data?.data} total={total} ambulances={ambulances.data?.data} />

      <div className="filters">
        <span className="filters__label" id="prio-label">
          Priority
        </span>
        <div className="chips" role="group" aria-labelledby="prio-label">
          {PRIORITY_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              className={`chip${priority === f.value ? ' chip--on' : ''}`}
              aria-pressed={priority === f.value}
              onClick={() => setPriority(f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="filters__spacer" />
        <label className="search">
          Search
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Patient name or phone"
            maxLength={100}
          />
        </label>
      </div>

      {all.isError && (
        <div className="banner banner--down" role="alert">
          <span className="banner__title">
            {offline ? 'Connection lost.' : 'The board could not be refreshed.'}
          </span>
          <span className="banner__text">
            {all.data
              ? `Showing data from ${formatTime(all.dataUpdatedAt)}. Retrying every 3 s; actions are paused.`
              : 'Retrying every 3 s.'}
            {!offline && all.error instanceof Error && ` (${all.error.message})`}
          </span>
          <button type="button" className="banner__btn" onClick={() => void all.refetch()}>
            Retry now
          </button>
        </div>
      )}

      {total !== undefined && total > BOARD_PAGE_SIZE && (
        <p className="board__note">
          Showing the first {BOARD_PAGE_SIZE} of {total} active bookings, most urgent first.
        </p>
      )}

      {bookings === undefined ? (
        <BoardSkeleton />
      ) : bookings.length === 0 && !filtered ? (
        <AllClear />
      ) : (
        <>
          {bookings.length === 0 && (
            <p className="board__note">No active bookings match these filters.</p>
          )}
          <Columns bookings={bookings} now={now} />
        </>
      )}
    </main>
  );
}

function Columns({ bookings, now }: { bookings: Booking[]; now: number }) {
  return (
    <div className="board">
      <div className="board__grid">
        {BOARD_COLUMNS.map((status) => {
          // The API already sorts critical first, then oldest first.
          const cards = bookings.filter((b) => b.status === status);
          return (
            <section key={status} className="column" aria-labelledby={`col-${status}`}>
              <header className="column__head">
                <span className={`column__dot column__dot--${status}`} aria-hidden="true" />
                <h2 id={`col-${status}`} className="column__title">
                  {STATUS_LABEL[status]}
                </h2>
                <span className="mono column__key">{status}</span>
                <span className="column__count">{cards.length}</span>
              </header>
              {cards.map((b) => (
                <BookingCard key={b.id} booking={b} now={now} />
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div className="board" aria-busy="true" aria-label="Loading bookings">
      <div className="board__grid">
        {BOARD_COLUMNS.map((status) => (
          <section key={status} className="column">
            <div className="sk" style={{ width: 110, height: 18, margin: 4 }} />
            {[0, 1].map((i) => (
              <div key={i} className="card card--skeleton">
                <div className="sk" style={{ width: 64, height: 16 }} />
                <div className="sk" style={{ width: '60%', height: 18 }} />
                <div className="sk" style={{ width: '80%', height: 12 }} />
                <div className="sk" style={{ width: '100%', height: 40 }} />
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

function AllClear() {
  return (
    <section className="empty">
      <span className="empty__icon" aria-hidden="true">
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#067647"
          strokeWidth="2.2"
        >
          <path d="m5 12 5 5 9-10" />
        </svg>
      </span>
      <h2 className="empty__title">All clear</h2>
      <p className="empty__text">No active bookings. Every ambulance is free.</p>
    </section>
  );
}
