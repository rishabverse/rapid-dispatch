import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatMinutes } from '../../lib/format';
import { waitState } from '../../lib/wait';
import type { Ambulance, Booking, DailySummary } from '../../types/api';

function Kpi({ label, children, tone }: { label: string; children: ReactNode; tone?: 'alert' }) {
  return (
    <div className="kpi">
      <div className="kpi__label">{label}</div>
      <div className={`kpi__value${tone === 'alert' ? ' kpi__value--alert' : ''}`}>{children}</div>
    </div>
  );
}

/**
 * The four numbers above the board: three from the unfiltered board data and
 * the fleet, the fourth from today's daily summary.
 */
export function KpiStrip({
  bookings,
  total,
  ambulances,
  today,
  now,
}: {
  bookings: Booking[] | undefined;
  total: number | undefined;
  ambulances: Ambulance[] | undefined;
  today: DailySummary | undefined;
  now: number;
}) {
  const criticalWaiting = bookings?.filter(
    (b) => b.priority === 'critical' && b.status === 'requested',
  ).length;
  const overdue = bookings?.filter((b) => waitState(b, now)?.overdue).length;
  const free = ambulances?.filter((a) => a.status === 'available');
  const dash = '—';

  return (
    <section className="kpis" aria-label="Summary">
      <Kpi label="Active bookings">{total ?? dash}</Kpi>
      <Kpi label="Critical, waiting for ambulance" tone="alert">
        {criticalWaiting ?? dash}
      </Kpi>
      <Kpi label="Over target wait" tone={overdue ? 'alert' : undefined}>
        {overdue ?? dash}
      </Kpi>
      <Kpi label="Ambulances available">
        {free ? free.length : dash}
        {ambulances && (
          <span className="kpi__sub">
            {' '}
            / {ambulances.length} · {free?.filter((a) => a.type === 'ALS').length} ALS
          </span>
        )}
      </Kpi>
      <div className="kpi">
        <div className="kpi__label">Avg requested → at pickup, today</div>
        <div className="kpi__value">{today ? formatMinutes(today.avgMinutesToPickup) : dash}</div>
        {today && (
          <div className="kpi__note">
            {today.pickupSample} of {today.totalBookings} reached pickup ·{' '}
            <Link to="/summary">Daily summary</Link>
          </div>
        )}
      </div>
    </section>
  );
}
