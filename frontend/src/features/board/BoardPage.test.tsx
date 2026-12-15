import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  makeAmbulance,
  makeBooking,
  mockApi,
  on,
  page,
  renderWithProviders,
  summaryHandler,
} from '../../test/utils';
import { BoardPage } from './BoardPage';

afterEach(() => {
  vi.unstubAllGlobals();
});

const fleet = [
  makeAmbulance({ vehicleNumber: 'TS09EA1001', type: 'ALS', status: 'busy' }),
  makeAmbulance({ vehicleNumber: 'TS09EA1002', type: 'BLS' }),
  makeAmbulance({ vehicleNumber: 'TS09EA1004', type: 'ALS' }),
];

describe('BoardPage', () => {
  it('puts each booking in its status column and fills the KPIs', async () => {
    const bookings = [
      makeBooking({ patientName: 'Ravi Kumar', priority: 'critical', status: 'requested' }),
      makeBooking({ patientName: 'Ananya Rao', priority: 'normal', status: 'requested' }),
      makeBooking({
        patientName: 'Meera Iyer',
        priority: 'critical',
        status: 'en_route',
        ambulance: { id: 'a1', vehicleNumber: 'TS09EA1001', type: 'ALS' },
        etaMinutes: 6,
      }),
    ];
    mockApi(
      on('GET', '/bookings', () => ({ body: page(bookings) })),
      on('GET', '/ambulances', () => ({ body: { data: fleet } })),
      summaryHandler({ totalBookings: 12, pickupSample: 8, avgMinutesToPickup: 10.3 }),
    );

    renderWithProviders(<BoardPage />);

    const requested = await screen.findByRole('region', { name: 'Requested' });
    const names = within(requested)
      .getAllByRole('article')
      .map((card) => within(card).getByText(/Ravi|Ananya/).textContent);
    expect(names).toEqual(['Ravi Kumar', 'Ananya Rao']);

    const enRoute = screen.getByRole('region', { name: 'En route' });
    expect(within(enRoute).getByText('TS09EA1001')).toBeInTheDocument();
    expect(within(enRoute).getByText('ETA 6 min')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'At pickup' })).queryAllByRole('article'),
    ).toHaveLength(0);

    const kpis = screen.getByRole('region', { name: 'Summary' });
    expect(within(kpis).getByText('Active bookings').nextSibling).toHaveTextContent('3');
    expect(within(kpis).getByText('Critical, waiting for ambulance').nextSibling).toHaveTextContent(
      '1',
    );
    const fleetKpi = within(kpis).getByText('Ambulances free').parentElement!;
    expect(fleetKpi).toHaveTextContent('2 of 3 free');
    expect(fleetKpi).toHaveTextContent('ALS 1 free · BLS 1 free · Fleet');
    expect(within(fleetKpi).getByText('2')).not.toHaveClass('kpi__value--alert');
    const avg = await within(kpis).findByText('10.3 min');
    expect(avg.nextSibling).toHaveTextContent('8 of 12 reached pickup · Daily summary');
    expect(within(kpis).getByRole('link', { name: 'Daily summary' })).toHaveAttribute(
      'href',
      '/summary',
    );
  });

  it('asks the API for active bookings, then searches and filters on the server', async () => {
    const calls = mockApi(
      on('GET', '/bookings', () => ({ body: page([makeBooking({ patientName: 'Ravi Kumar' })]) })),
      on('GET', '/ambulances', () => ({ body: { data: fleet } })),
      summaryHandler(),
    );
    const user = userEvent.setup();
    renderWithProviders(<BoardPage />);
    await screen.findByText('Ravi Kumar');

    const first = calls.find((c) => c.url.pathname === '/api/v1/bookings')!;
    expect(Object.fromEntries(first.url.searchParams)).toEqual({ active: 'true', pageSize: '100' });

    await user.type(screen.getByRole('searchbox', { name: /search/i }), 'ravi');
    await user.click(screen.getByRole('button', { name: 'Critical' }));

    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.url.searchParams.get('q') === 'ravi' &&
            c.url.searchParams.get('priority') === 'critical',
        ),
      ).toBe(true),
    );
    expect(screen.getByRole('button', { name: 'Critical' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('flags a request waiting past its target and says it will be auto-assigned', async () => {
    const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
    const late = makeBooking({
      patientName: 'Ravi Kumar',
      pickupAddress: 'Opp. JNTU gate 2',
      priority: 'critical',
      createdAt: minutesAgo(7),
      noAmbulanceSince: minutesAgo(7),
    });
    const inTime = makeBooking({ patientName: 'Asha Rao', createdAt: minutesAgo(3) }); // normal: 10
    mockApi(
      on('GET', '/bookings', () => ({ body: page([late, inTime]) })),
      on('GET', '/ambulances', () => ({ body: { data: fleet } })),
      summaryHandler(),
    );
    renderWithProviders(<BoardPage />);

    const card = await screen.findByRole('article', { name: 'Ravi Kumar, critical' });
    expect(card).toHaveTextContent('Pickup: Near Kukatpally · Opp. JNTU gate 2');
    expect(card).not.toHaveTextContent('17.49');
    expect(card).toHaveClass('card--overdue');
    expect(card).toHaveTextContent('Waiting 7 min · over 2 min target');
    expect(card).toHaveTextContent('No ambulance free · auto-assigns when one frees up');

    const ok = screen.getByRole('article', { name: 'Asha Rao, normal' });
    expect(ok).not.toHaveClass('card--overdue');
    expect(ok).not.toHaveTextContent(/target|auto-assigns/);

    const kpis = screen.getByRole('region', { name: 'Summary' });
    const overdueKpi = within(kpis).getByText('Over target wait').parentElement!;
    expect(overdueKpi).toHaveTextContent(
      'Over target wait1Requests still without an ambulance after 2 min (critical), 5 min (urgent) or 10 min (normal)',
    );

    const details = within(card).getByRole('link', { name: 'Details for Ravi Kumar' });
    expect(details).toHaveTextContent('Details');
    expect(details).toHaveAttribute('href', `/bookings/${late.id}`);
  });

  it('turns the fleet number red and explains it when every ambulance is out', async () => {
    const out = fleet.map((a) => ({ ...a, status: 'busy' as const }));
    mockApi(
      on('GET', '/bookings', () => ({ body: page([]) })),
      on('GET', '/ambulances', () => ({ body: { data: out } })),
      summaryHandler(),
    );
    renderWithProviders(<BoardPage />);
    const kpis = await screen.findByRole('region', { name: 'Summary' });
    const fleetKpi = (await within(kpis).findByText(/of 3 free/)).parentElement!;
    expect(fleetKpi).toHaveClass('kpi__value--alert');
    expect(fleetKpi).toHaveTextContent('0 of 3 free');
    expect(fleetKpi.nextSibling).toHaveTextContent(
      'All 3 on trips · waiting bookings auto-assign when one frees up',
    );
  });

  it('shows "All clear" when nothing is active', async () => {
    mockApi(
      on('GET', '/bookings', () => ({ body: page([]) })),
      on('GET', '/ambulances', () => ({ body: { data: fleet } })),
      summaryHandler(),
    );
    renderWithProviders(<BoardPage />);
    expect(await screen.findByRole('heading', { name: 'All clear' })).toBeInTheDocument();
  });

  it('says the connection is lost when the API cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    renderWithProviders(<BoardPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost.');
    expect(screen.getByRole('button', { name: 'Retry now' })).toBeInTheDocument();
  });
});
