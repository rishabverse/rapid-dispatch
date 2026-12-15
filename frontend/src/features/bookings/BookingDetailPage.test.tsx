import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detailOf, makeBooking, mockApi, on, renderWithProviders } from '../../test/utils';
import { BookingDetailPage } from './BookingDetailPage';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ambulance = { id: 'amb-1', vehicleNumber: 'TS09EA1001', type: 'ALS' as const };

function renderAt(id: string) {
  return renderWithProviders(<BookingDetailPage />, {
    path: '/bookings/:id',
    initialPath: `/bookings/${id}`,
  });
}

describe('BookingDetailPage', () => {
  it('shows the trip so far, what is left, and the next action', async () => {
    const booking = detailOf(
      makeBooking({
        patientName: 'Meera Iyer',
        priority: 'critical',
        status: 'assigned',
        ambulance,
        distanceKm: 1.7,
        etaMinutes: 6,
      }),
      [
        {
          fromStatus: null,
          toStatus: 'requested',
          ambulanceId: null,
          reason: null,
          changedAt: '2026-12-15T04:32:14.000Z',
        },
        {
          fromStatus: 'requested',
          toStatus: 'assigned',
          ambulanceId: 'amb-1',
          reason: null,
          changedAt: '2026-12-15T04:33:01.000Z',
        },
      ],
    );
    mockApi(on('GET', `/bookings/${booking.id}`, () => ({ body: booking })));
    renderAt(booking.id);

    expect(await screen.findByRole('heading', { name: 'Meera Iyer' })).toBeInTheDocument();
    const steps = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(steps.map((s) => s.className.split(' ')[1])).toEqual([
      'step--done',
      'step--current',
      'step--todo',
      'step--todo',
      'step--todo',
      'step--todo',
    ]);
    expect(steps[0]).toHaveTextContent('15 Dec 2026, 10:02');
    expect(steps[1]).toHaveTextContent(
      '10:03:01 · TS09EA1001 (ALS), 1.7 km away · 47 s after request',
    );
    expect(steps[4]).toHaveTextContent('cancelling is blocked from here');

    expect(screen.getByText('ALS · advanced life support')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark en route →' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cancel booking' })).toBeEnabled();
  });

  it('ends a cancelled trip at Cancelled, with the reason', async () => {
    const booking = detailOf(makeBooking({ patientName: 'Sana Begum', status: 'cancelled' }), [
      {
        fromStatus: null,
        toStatus: 'requested',
        ambulanceId: null,
        reason: null,
        changedAt: '2026-12-15T04:00:00.000Z',
      },
      {
        fromStatus: 'requested',
        toStatus: 'cancelled',
        ambulanceId: null,
        reason: 'Caller unreachable',
        changedAt: '2026-12-15T04:05:00.000Z',
      },
    ]);
    mockApi(on('GET', `/bookings/${booking.id}`, () => ({ body: booking })));
    renderAt(booking.id);

    await screen.findByRole('heading', { name: 'Sana Begum' });
    const steps = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(steps).toHaveLength(2);
    expect(steps[1]).toHaveTextContent('Cancelled');
    expect(steps[1]).toHaveTextContent('reason: Caller unreachable');
    expect(screen.getByText('None: cancelled before assignment.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cancel/i })).not.toBeInTheDocument();
  });

  it('says so when the booking does not exist', async () => {
    mockApi(
      on('GET', '/bookings/nope', () => ({
        status: 400,
        body: { error: { code: 'INVALID_ID', message: 'id must be a valid UUID' } },
      })),
    );
    renderAt('nope');
    expect(await screen.findByRole('heading', { name: 'Booking not found' })).toBeInTheDocument();
  });
});
