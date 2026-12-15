import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { PriorityBadge } from '../../components/Badges';
import { ConnectionBanner } from '../../components/ConnectionBanner';
import { formatDay, formatMinutes, isIsoDate, shiftDay, todayInIst } from '../../lib/format';
import { useNow } from '../../lib/hooks';
import { STATUS_LABEL } from '../../lib/status';
import type { DailySummary } from '../../types/api';
import { BOOKING_STATUSES } from '../../types/enums';
import '../board/board.css';
import '../fleet/fleet.css';
import { useDailySummary } from './queries';
import './summary.css';

/**
 * GET /reports/daily-summary for one IST day (F-23). The day lives in the URL
 * (?date=YYYY-MM-DD) so a summary can be linked; no date, a malformed one or a
 * future one all mean today.
 */
export function SummaryPage() {
  const [params, setParams] = useSearchParams();
  const today = todayInIst(useNow(60_000));
  const asked = params.get('date') ?? '';
  const date = isIsoDate(asked) && asked <= today ? asked : today;
  const isToday = date === today;
  const summary = useDailySummary(date, { today: isToday });
  const data = summary.data;

  const go = (next: string) => setParams(next === today ? {} : { date: next }, { replace: true });

  return (
    <main className="page">
      <div className="summary__head">
        <div>
          <h1 className="page__title">Daily summary</h1>
          <p className="page__lead">
            Bookings created on {formatDay(date)} (IST)
            {isToday && ' · today so far, refreshes every 30 s'}
          </p>
        </div>
        <div className="summary__date" role="group" aria-label="Day">
          <button type="button" className="btn" onClick={() => go(shiftDay(date, -1))}>
            ← Previous day
          </button>
          <input
            type="date"
            className="input"
            aria-label="Date"
            value={date}
            max={today}
            onChange={(e) => {
              const v = e.target.value;
              if (isIsoDate(v) && v <= today) go(v);
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={isToday}
            onClick={() => go(shiftDay(date, 1))}
          >
            Next day →
          </button>
          {!isToday && (
            <button type="button" className="btn" onClick={() => go(today)}>
              Today
            </button>
          )}
        </div>
      </div>

      <ConnectionBanner query={summary} what="The summary" />

      <Cards data={data} />

      {data && data.totalBookings === 0 ? (
        <div className="summary__empty">No bookings on {formatDay(date, { weekday: false })}.</div>
      ) : (
        <div className="summary__panels">
          <Panel title="By current status">
            <StatusBars data={data} />
          </Panel>
          <Panel title="By priority">
            <PriorityTable data={data} />
          </Panel>
        </div>
      )}

      <p className="page__foot">
        Each booking is counted on the IST day it was created, under the status it has now. Time to
        pickup runs from the request to the first “at pickup” step; bookings that never got there
        are left out of the average.
      </p>
    </main>
  );
}

function Cards({ data }: { data: DailySummary | undefined }) {
  const dash = '—';
  return (
    <section className="kpis" aria-label="Day totals" aria-busy={!data}>
      <Card label="Bookings">{data ? data.totalBookings : dash}</Card>
      <Card
        label="Avg requested → at pickup"
        note={data && `${data.pickupSample} of ${data.totalBookings} reached pickup`}
      >
        {data ? formatMinutes(data.avgMinutesToPickup) : dash}
      </Card>
      <Card label="Completed">{data ? data.byStatus.completed : dash}</Card>
      <Card label="Cancelled">{data ? data.byStatus.cancelled : dash}</Card>
    </section>
  );
}

function Card({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="kpi">
      <div className="kpi__label">{label}</div>
      <div className="kpi__value">{children}</div>
      {note && <div className="kpi__note">{note}</div>}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel" aria-label={title}>
      <h2 className="panel__title">{title}</h2>
      {children}
    </section>
  );
}

/** One labelled row per status: the count, its share of the day, a bar for scale. */
function StatusBars({ data }: { data: DailySummary | undefined }) {
  if (!data) return <Skeleton rows={7} />;
  const max = Math.max(1, ...Object.values(data.byStatus));
  return (
    <ul className="bars">
      {BOOKING_STATUSES.map((status) => {
        const n = data.byStatus[status];
        const share = Math.round((n / data.totalBookings) * 100);
        return (
          <li
            key={status}
            className="bars__row"
            title={`${n} of ${data.totalBookings} (${share}%)`}
          >
            <span className="bars__label">
              <span className={`column__dot column__dot--${status}`} aria-hidden="true" />
              {STATUS_LABEL[status]}
            </span>
            <span className="bars__track" aria-hidden="true">
              {n > 0 && <span className="bars__fill" style={{ width: `${(n / max) * 100}%` }} />}
            </span>
            <span className="bars__value">
              {n} <span className="t__muted">· {share}%</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function PriorityTable({ data }: { data: DailySummary | undefined }) {
  if (!data) return <Skeleton rows={3} />;
  return (
    <table className="t t--compact">
      <thead>
        <tr>
          <th scope="col">Priority</th>
          <th scope="col" className="num">
            Bookings
          </th>
          <th scope="col" className="num">
            Reached pickup
          </th>
          <th scope="col" className="num">
            Avg to pickup
          </th>
        </tr>
      </thead>
      <tbody>
        {data.byPriority.map((p) => (
          <tr key={p.priority}>
            <th scope="row">
              <PriorityBadge priority={p.priority} />
            </th>
            <td className="num">{p.bookings}</td>
            <td className="num">{p.pickupSample}</td>
            <td className="num">{formatMinutes(p.avgMinutesToPickup)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Skeleton({ rows }: { rows: number }) {
  return (
    <div className="summary__skeleton">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sk" style={{ height: 14, width: `${90 - i * 7}%` }} />
      ))}
    </div>
  );
}
