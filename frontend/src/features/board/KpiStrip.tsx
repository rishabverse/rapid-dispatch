import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatMinutes } from '../../lib/format';
import { waitState } from '../../lib/wait';
import type { Ambulance, Booking, DailySummary } from '../../types/api';
import { WAIT_TARGET_MINUTES } from '../../types/enums';

function Kpi({
  label,
  children,
  tone,
  note,
}: {
  label: string;
  children: ReactNode;
  tone?: 'alert';
  note?: ReactNode;
}) {
  return (
    <div className="kpi">
      <div className="kpi__label">{label}</div>
      <div className={`kpi__value${tone === 'alert' ? ' kpi__value--alert' : ''}`}>{children}</div>
      {note && <div className="kpi__note">{note}</div>}
    </div>
  );
}

/**
 * Free ambulances out of the fleet, split by type: "2 of 12 free" over
 * "ALS 1 free · BLS 1 free". With none free it turns red and says what
 * happens to waiting bookings.
 */
function FleetKpi({ ambulances }: { ambulances: Ambulance[] | undefined }) {
  if (!ambulances) return <Kpi label="Ambulances free">—</Kpi>;
  const free = ambulances.filter((a) => a.status === 'available');
  const freeOf = (type: Ambulance['type']) => free.filter((a) => a.type === type).length;
  return (
    <div className="kpi">
      <div className="kpi__label">Ambulances free</div>
      <div className={`kpi__value${free.length === 0 ? ' kpi__value--alert' : ''}`}>
        {free.length}
        <span className="kpi__sub"> of {ambulances.length} free</span>
      </div>
      <div className="kpi__note">
        {free.length === 0 ? (
          `All ${ambulances.length} on trips · waiting bookings auto-assign when one frees up`
        ) : (
          <>
            ALS {freeOf('ALS')} free · BLS {freeOf('BLS')} free ·{' '}
            <Link to="/ambulances">Fleet</Link>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The numbers above the board: from the unfiltered board data, the fleet,
 * and today's daily summary.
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
  const dash = '—';

  return (
    <section className="kpis" aria-label="Summary">
      <Kpi label="Active bookings">{total ?? dash}</Kpi>
      <Kpi label="Critical, waiting for ambulance" tone="alert">
        {criticalWaiting ?? dash}
      </Kpi>
      <Kpi
        label="Over target wait"
        tone={overdue ? 'alert' : undefined}
        note={`Requests still without an ambulance after ${WAIT_TARGET_MINUTES.critical} min (critical), ${WAIT_TARGET_MINUTES.urgent} min (urgent) or ${WAIT_TARGET_MINUTES.normal} min (normal)`}
      >
        {overdue ?? dash}
      </Kpi>
      <FleetKpi ambulances={ambulances} />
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
