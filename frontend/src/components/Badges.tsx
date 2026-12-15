import { PRIORITY_LABEL, STATUS_LABEL } from '../lib/status';
import type { BookingPriority, BookingStatus } from '../types/enums';

export function PriorityBadge({ priority }: { priority: BookingPriority }) {
  return <span className={`badge badge--${priority}`}>{PRIORITY_LABEL[priority]}</span>;
}

export function StatusPill({ status }: { status: BookingStatus }) {
  return (
    <span className={`pill pill--${status}`}>
      <span className="pill__dot" aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function AmbulanceIcon({
  size = 16,
  color = 'currentColor',
}: {
  size?: number;
  color?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M3 16V8h10l4 4h4v4M7 18a2 2 0 1 0 0-.01M17 18a2 2 0 1 0 0-.01M8 10v4M6 12h4" />
    </svg>
  );
}
