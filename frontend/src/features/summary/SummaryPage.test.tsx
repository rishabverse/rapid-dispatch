import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { todayInIst } from '../../lib/format';
import { mockApi, renderWithProviders, summaryHandler } from '../../test/utils';
import { SummaryPage } from './SummaryPage';

afterEach(() => {
  vi.unstubAllGlobals();
});

const busyDay = {
  totalBookings: 12,
  byStatus: {
    requested: 1,
    assigned: 0,
    en_route: 1,
    at_pickup: 0,
    to_hospital: 1,
    completed: 7,
    cancelled: 2,
  },
  byPriority: [
    { priority: 'critical' as const, bookings: 5, avgMinutesToPickup: 8, pickupSample: 4 },
    { priority: 'urgent' as const, bookings: 4, avgMinutesToPickup: 15, pickupSample: 4 },
    { priority: 'normal' as const, bookings: 3, avgMinutesToPickup: null, pickupSample: 0 },
  ],
  avgMinutesToPickup: 10.3,
  pickupSample: 8,
};

function render(path = '/summary', summary = {}) {
  const calls = mockApi(summaryHandler(summary));
  const view = renderWithProviders(<SummaryPage />, { path: '/summary', initialPath: path });
  const asked = () =>
    calls
      .filter((c) => c.url.pathname === '/api/v1/reports/daily-summary')
      .map((c) => c.url.searchParams.get('date'));
  return { asked, user: userEvent.setup(), ...view };
}

const valueOf = (label: string) =>
  within(screen.getByRole('region', { name: 'Day totals' })).getByText(label).nextSibling;

describe('SummaryPage', () => {
  it("shows today's totals, status breakdown and per-priority pickup times", async () => {
    const { asked } = render('/summary', busyDay);
    await screen.findByText('10.3 min');
    expect(asked()).toEqual([todayInIst()]);
    expect(screen.getByText(/today so far/)).toBeInTheDocument();

    expect(valueOf('Bookings')).toHaveTextContent('12');
    expect(valueOf('Avg requested → at pickup')).toHaveTextContent('10.3 min');
    expect(screen.getByText('8 of 12 reached pickup')).toBeInTheDocument();
    expect(valueOf('Completed')).toHaveTextContent('7');
    expect(valueOf('Cancelled')).toHaveTextContent('2');

    const bars = screen.getByRole('region', { name: 'By current status' });
    expect(within(bars).getByText('Completed').closest('li')).toHaveTextContent('7 · 58%');
    expect(within(bars).getByText('Assigned').closest('li')).toHaveTextContent('0 · 0%');

    const rows = within(screen.getByRole('region', { name: 'By priority' })).getAllByRole('row');
    expect(rows.slice(1).map((r) => r.textContent)).toEqual([
      'Critical548 min',
      'Urgent4415 min',
      'Normal30—',
    ]);
  });

  it('reads the day from the URL and steps between days', async () => {
    const { asked, user, router } = render('/summary?date=2026-12-14');
    expect(await screen.findByText('No bookings on 14 Dec 2026.')).toBeInTheDocument();
    expect(screen.getByText(/Mon, 14 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-14');

    await user.click(screen.getByRole('button', { name: '← Previous day' }));
    await waitFor(() => expect(asked()).toEqual(['2026-12-14', '2026-12-13']));
    expect(router.state.location.search).toBe('?date=2026-12-13');

    await user.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(asked().at(-1)).toBe(todayInIst()));
    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('button', { name: 'Next day →' })).toBeDisabled();
  });

  it('treats a future or malformed date as today', async () => {
    const { asked } = render('/summary?date=2999-01-01');
    await screen.findByText(/No bookings on/);
    expect(asked()).toEqual([todayInIst()]);

    vi.unstubAllGlobals();
    const again = render('/summary?date=2026-02-30');
    await waitFor(() => expect(again.asked()).toEqual([todayInIst()]));
  });
});
