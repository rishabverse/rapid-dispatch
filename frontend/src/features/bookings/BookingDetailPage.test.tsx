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
    const assignedSms =
      'RapidDispatch: Hi Meera, ambulance TS09EA1001 (ALS) is on its way to you. ETA ~6 min. ' +
      'You will be taken to CityCare Hospital.';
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
    booking.notifications = [
      {
        event: 'booking.assigned',
        at: '2026-12-15T04:33:01.000Z',
        to: booking.phone,
        text: assignedSms,
      },
    ];
    mockApi(on('GET', `/bookings/${booking.id}`, () => ({ body: booking })));
    renderAt(booking.id);

    expect(await screen.findByRole('heading', { name: 'Meera Iyer' })).toBeInTheDocument();
    const steps = within(screen.getByRole('region', { name: 'Status history' })).getAllByRole(
      'listitem',
    );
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

    const sms = screen.getByRole('region', { name: 'Patient SMS' });
    const [message] = within(sms).getAllByRole('listitem');
    expect(message).toHaveTextContent(`Ambulance assigned10:03:01${assignedSms}`);
    expect(within(sms).getByText(/^To/)).toHaveTextContent('To +91 98480 22211');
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
    const steps = within(screen.getByRole('region', { name: 'Status history' })).getAllByRole(
      'listitem',
    );
    expect(steps).toHaveLength(2);
    expect(steps[1]).toHaveTextContent('Cancelled');
    expect(steps[1]).toHaveTextContent('reason: Caller unreachable');
    expect(screen.getByText('None: cancelled before assignment.')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Patient SMS' })).getByText(
        'None: cancelled before an ambulance was assigned.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cancel/i })).not.toBeInTheDocument();
  });

  it('says a waiting booking will be auto-assigned, and shows the waiting SMS', async () => {
    const booking = detailOf(
      makeBooking({ patientName: 'Ravi Kumar', noAmbulanceSince: '2026-12-15T04:33:01.000Z' }),
      [
        {
          fromStatus: null,
          toStatus: 'requested',
          ambulanceId: null,
          reason: null,
          changedAt: '2026-12-15T04:33:00.000Z',
        },
      ],
    );
    booking.notifications = [
      {
        event: 'booking.waiting',
        at: '2026-12-15T04:33:01.000Z',
        to: booking.phone,
        text: 'RapidDispatch: Hi Ravi, we have your request.',
      },
    ];
    mockApi(on('GET', `/bookings/${booking.id}`, () => ({ body: booking })));
    renderAt(booking.id);

    await screen.findByRole('heading', { name: 'Ravi Kumar' });
    expect(
      screen.getByText('No ambulance free since 10:03:01 · auto-assigns when one frees up.'),
    ).toBeInTheDocument();
    const sms = screen.getByRole('region', { name: 'Patient SMS' });
    expect(within(sms).getByRole('listitem')).toHaveTextContent(
      'Waiting for ambulance10:03:01RapidDispatch: Hi Ravi, we have your request.',
    );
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
