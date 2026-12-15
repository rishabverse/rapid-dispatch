import type { LatLng } from '../types/api';

/** Short, readable booking reference: the first 8 characters of the UUID. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}

/** "+919848022211" -> "+91 98480 22211"; anything else is returned unchanged. */
export function formatPhone(e164: string): string {
  const match = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return match ? `+91 ${match[1]} ${match[2]}` : e164;
}

/** Whole minutes from `iso` to `now`, never negative. */
export function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
}

/** "just now", "4 min ago", "1 h 05 min ago". */
export function formatAgo(minutes: number): string {
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h ${String(m).padStart(2, '0')} min ago`;
}

export function formatCoords({ latitude, longitude }: LatLng): string {
  return `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
}

/** The control room works in IST whatever the browser's zone is. */
const IST = 'Asia/Kolkata';

/** "10:03:01" in IST. */
export function formatTime(iso: string | number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

/** Today's IST calendar day as YYYY-MM-DD, the day the summary report counts in. */
export function todayInIst(now: number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date(now));
}

/** True for a real YYYY-MM-DD calendar date. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

/** YYYY-MM-DD moved by `days` calendar days. */
export function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "Mon, 14 Dec 2026" for a YYYY-MM-DD calendar day (no zone shift). */
export function formatDay(date: string, { weekday = true } = {}): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: weekday ? 'short' : undefined,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${date}T00:00:00Z`));
}

/** "10.3 min", or "—" when nothing reached pickup. */
export function formatMinutes(minutes: number | null): string {
  return minutes === null ? '—' : `${minutes} min`;
}

/** "15 Dec 2026, 10:02" in IST. */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}
