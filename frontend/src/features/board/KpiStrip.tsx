import type { ReactNode } from 'react';
import type { Ambulance, Booking } from '../../types/api';

function Kpi({ label, children, tone }: { label: string; children: ReactNode; tone?: 'alert' }) {
  return (
    <div className="kpi">
      <div className="kpi__label">{label}</div>
      <div className={`kpi__value${tone === 'alert' ? ' kpi__value--alert' : ''}`}>{children}</div>
    </div>
  );
}

/** The four numbers above the board, from the unfiltered board data and the fleet. */
export function KpiStrip({
  bookings,
  total,
  ambulances,
}: {
  bookings: Booking[] | undefined;
  total: number | undefined;
  ambulances: Ambulance[] | undefined;
}) {
  const criticalWaiting = bookings?.filter(
    (b) => b.priority === 'critical' && b.status === 'requested',
  ).length;
  const free = ambulances?.filter((a) => a.status === 'available');
  const dash = '—';

  return (
    <section className="kpis" aria-label="Summary">
      <Kpi label="Active bookings">{total ?? dash}</Kpi>
      <Kpi label="Critical, waiting for ambulance" tone="alert">
        {criticalWaiting ?? dash}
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
        <div className="kpi__value">{dash}</div>
        <div className="kpi__note">from GET /summary (M8)</div>
      </div>
    </section>
  );
}
