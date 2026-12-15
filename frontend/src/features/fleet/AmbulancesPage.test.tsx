import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  makeAmbulance,
  makeBooking,
  mockApi,
  on,
  page,
  renderWithProviders,
} from '../../test/utils';
import { AmbulancesPage } from './AmbulancesPage';

afterEach(() => {
  vi.unstubAllGlobals();
});

const trip = makeBooking({ patientName: 'Meera Iyer', priority: 'critical', status: 'en_route' });
const fleet = [
  makeAmbulance({
    vehicleNumber: 'TS09EA1001',
    type: 'ALS',
    status: 'busy',
    baseArea: 'Gachibowli',
    currentBookingId: trip.id,
  }),
  makeAmbulance({ vehicleNumber: 'TS09EA1002', type: 'BLS', baseArea: 'HITEC City' }),
  makeAmbulance({ vehicleNumber: 'TS09EA1004', type: 'ALS', baseArea: 'Ameerpet' }),
];

function setup() {
  mockApi(
    on('GET', '/ambulances', () => ({ body: { data: fleet } })),
    on('GET', '/bookings', () => ({ body: page([trip]) })),
  );
  return { user: userEvent.setup(), ...renderWithProviders(<AmbulancesPage />) };
}

const vehicles = () => screen.getAllByRole('rowheader').map((th) => th.textContent);

describe('AmbulancesPage', () => {
  it('lists the fleet and names the booking a busy unit is on', async () => {
    setup();
    expect(
      await screen.findByText('3 vehicles across Hyderabad · 2 available (1 ALS)'),
    ).toBeInTheDocument();
    expect(vehicles()).toEqual(['TS09EA1001', 'TS09EA1002', 'TS09EA1004']);

    const busyRow = screen.getByRole('row', { name: /TS09EA1001/ });
    const where = within(busyRow).getByText('Near Gachibowli');
    expect(where).toHaveAttribute('title', '17.4401, 78.3489');
    expect(within(busyRow).getByText('Busy')).toBeInTheDocument();
    const details = await within(busyRow).findByRole('link', { name: 'Details for Meera Iyer' });
    expect(details).toHaveAttribute('href', `/bookings/${trip.id}`);
    expect(details).toHaveTextContent('Details →');
    expect(within(busyRow).getByText('Meera Iyer')).toBeInTheDocument();
    expect(within(busyRow).getByText('Critical')).toBeInTheDocument();
    expect(within(busyRow).getByText('En route')).toBeInTheDocument();
  });

  it('filters by status and by type, together', async () => {
    const { user } = setup();
    await screen.findByText('TS09EA1001');

    const chipNames = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(chipNames()).toEqual([
      'All (3)',
      'Available (2)',
      'Busy (1)',
      'ALS + BLS (3)',
      'ALS only (2)',
      'BLS only (1)',
    ]);

    await user.click(screen.getByRole('button', { name: 'Available (2)' }));
    expect(vehicles()).toEqual(['TS09EA1002', 'TS09EA1004']);

    // Type counts now count available units only.
    expect(screen.getByRole('button', { name: 'ALS only (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'BLS only (1)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ALS only (1)' }));
    expect(vehicles()).toEqual(['TS09EA1004']);

    // Status counts now count ALS units only.
    expect(screen.getByRole('button', { name: 'All (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Busy (1)' }));
    await user.click(screen.getByRole('button', { name: 'BLS only (0)' }));
    expect(screen.queryAllByRole('rowheader')).toHaveLength(0);
    expect(screen.getByText('No ambulances match these filters.')).toBeInTheDocument();
  });
});
