import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Booking } from '../../types/api';
import {
  detailOf,
  hospitals,
  makeAmbulance,
  makeBooking,
  mockApi,
  on,
  page,
  renderWithProviders,
  summaryHandler,
} from '../../test/utils';
import { BoardPage } from '../board/BoardPage';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ambulance = { id: 'amb-12', vehicleNumber: 'TS09EA1012', type: 'ALS' as const };
const fleetHandler = on('GET', '/ambulances', () => ({
  body: { data: [makeAmbulance({ vehicleNumber: 'TS09EA1012' })] },
}));

function cardOf(name: string) {
  return screen.getByRole('article', { name: new RegExp(`^${name},`) });
}

describe('card actions', () => {
  it('shows the one next step per status, and Cancel only while cancellable', async () => {
    const bookings: Booking[] = [
      makeBooking({ patientName: 'Asha', status: 'requested' }),
      makeBooking({ patientName: 'Bala', status: 'assigned', ambulance }),
      makeBooking({ patientName: 'Chitra', status: 'en_route', ambulance }),
      makeBooking({ patientName: 'Dev', status: 'at_pickup', ambulance }),
      makeBooking({ patientName: 'Esha', status: 'to_hospital', ambulance }),
    ];
    mockApi(
      on('GET', '/bookings', () => ({ body: page(bookings) })),
      fleetHandler,
      summaryHandler(),
    );
    renderWithProviders(<BoardPage />);
    await screen.findByText('Asha');

    const buttons = (name: string) =>
      within(cardOf(name))
        .getAllByRole('button')
        .map((b) => b.textContent);
    expect(buttons('Asha')).toEqual(['Assign nearest', 'Cancel']);
    expect(buttons('Bala')).toEqual(['Mark en route', 'Cancel']);
    expect(buttons('Chitra')).toEqual(['Arrived at pickup', 'Cancel']);
    expect(buttons('Dev')).toEqual(['Leave for hospital', 'Cancel']);
    expect(buttons('Esha')).toEqual(['Mark completed']);
  });

  it('assigns once however often it is clicked, then reports the assignment', async () => {
    const booking = makeBooking({ patientName: 'Ravi Kumar', priority: 'critical' });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const calls = mockApi(
      on('GET', '/bookings', () => ({ body: page([booking]) })),
      fleetHandler,
      summaryHandler(),
      on('POST', `/bookings/${booking.id}/assign`, () => ({
        body: {
          ...detailOf({ ...booking, status: 'assigned', ambulance }),
          assignment: {
            ambulance,
            distanceKm: 2.4,
            etaMinutes: 9,
            selectionReason: 'ALS preferred for critical',
          },
        },
      })),
    );
    // Hold the assign response until both clicks have happened.
    const fetchMock = vi.mocked(fetch);
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      if (init?.method === 'POST') await gate;
      return original(input, init);
    });

    const user = userEvent.setup();
    renderWithProviders(<BoardPage />);
    const button = await within(await screen.findByRole('article')).findByRole('button', {
      name: 'Assign nearest',
    });
    await user.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Assigning…');
    await user.click(button);
    release();

    expect(await screen.findByRole('status')).toHaveTextContent(
      'TS09EA1012 (ALS) to Ravi Kumar · 2.4 km, ETA 9 min. ALS preferred for critical.',
    );
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('explains a 409 NO_AMBULANCE_AVAILABLE', async () => {
    const booking = makeBooking({ patientName: 'Farhan Ali' });
    mockApi(
      on('GET', '/bookings', () => ({ body: page([booking]) })),
      fleetHandler,
      summaryHandler(),
      on('POST', `/bookings/${booking.id}/assign`, () => ({
        status: 409,
        body: { error: { code: 'NO_AMBULANCE_AVAILABLE', message: 'No ambulance is available.' } },
      })),
    );
    const user = userEvent.setup();
    renderWithProviders(<BoardPage />);
    await user.click(await screen.findByRole('button', { name: 'Assign nearest' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No ambulance available');
    expect(alert).toHaveTextContent(
      'Farhan Ali is waiting in Requested and will be auto-assigned as soon as one is free',
    );
  });

  it('moves a booking on with PATCH and the explicit next status', async () => {
    const booking = makeBooking({ patientName: 'Meera Iyer', status: 'assigned', ambulance });
    const calls = mockApi(
      on('GET', '/bookings', () => ({ body: page([booking]) })),
      fleetHandler,
      summaryHandler(),
      on('PATCH', `/bookings/${booking.id}/status`, () => ({
        body: detailOf({ ...booking, status: 'en_route' }),
      })),
    );
    const user = userEvent.setup();
    renderWithProviders(<BoardPage />);
    await user.click(await screen.findByRole('button', { name: 'Mark en route' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ status: 'en_route' });
  });

  it('cancels with the chosen reason after confirming', async () => {
    const booking = makeBooking({ patientName: 'Suresh Reddy', status: 'assigned', ambulance });
    const calls = mockApi(
      on('GET', '/bookings', () => ({ body: page([booking]) })),
      fleetHandler,
      summaryHandler(),
      on('PATCH', `/bookings/${booking.id}/status`, () => ({
        body: detailOf({ ...booking, status: 'cancelled' }),
      })),
    );
    const user = userEvent.setup();
    renderWithProviders(<BoardPage />);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    const dialog = screen.getByRole('dialog', { name: "Cancel Suresh Reddy's booking?" });
    expect(dialog).toHaveTextContent('TS09EA1012 (ALS) is on this call');
    await user.click(within(dialog).getByLabelText('Caller unreachable'));
    await user.type(within(dialog).getByLabelText('Reason details'), 'no answer x3');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    expect(await screen.findByRole('status')).toHaveTextContent('TS09EA1012 is free again');
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({
      status: 'cancelled',
      reason: 'Caller unreachable: no answer x3',
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('new booking form', () => {
  function fillValid(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
    return (async () => {
      await user.type(within(dialog).getByLabelText('Patient name'), 'Ravi Kumar');
      await user.type(within(dialog).getByLabelText('Phone'), '98480 22211');
      await user.selectOptions(within(dialog).getByLabelText('Pickup area'), 'Kukatpally');
      await user.selectOptions(
        within(dialog).getByLabelText('Destination hospital'),
        hospitals[0]!.id,
      );
      await user.click(within(dialog).getByLabelText(/Critical/));
    })();
  }

  function handlers(createResponses: { status?: number; body: unknown }[]) {
    let n = 0;
    return mockApi(
      on('GET', '/bookings', () => ({ body: page([]) })),
      fleetHandler,
      summaryHandler(),
      on('GET', '/hospitals', () => ({ body: { data: hospitals } })),
      on('POST', '/bookings', () => createResponses[Math.min(n++, createResponses.length - 1)]!),
      (call) =>
        call.method === 'POST' && call.url.pathname.endsWith('/assign')
          ? {
              body: {
                ...detailOf(makeBooking({ patientName: 'Ravi Kumar', status: 'assigned' })),
                assignment: {
                  ambulance,
                  distanceKm: 1.2,
                  etaMinutes: 4,
                  selectionReason: 'ALS preferred for critical',
                },
              },
            }
          : undefined,
    );
  }

  it('shows the API field errors under their fields', async () => {
    handlers([
      {
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request body is invalid.',
            details: {
              fields: {
                phone: 'phone must be a valid 10-digit Indian mobile number',
                pickup: 'pickup must be within Hyderabad service area',
                pickupAddress: 'pickupAddress must be at most 200 characters',
              },
            },
          },
        },
      },
    ]);
    const { router } = renderWithProviders(<BoardPage />);
    await router.navigate('/?new=1');
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'New booking' });
    await screen.findByRole('option', { name: /CityCare/ });
    await fillValid(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Create booking' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '400 VALIDATION_ERROR. 3 fields need fixing.',
    );
    expect(
      within(dialog).getByText('phone must be a valid 10-digit Indian mobile number'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('pickup must be within Hyderabad service area'),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Pickup address or landmark/)).toHaveAccessibleDescription(
      'pickupAddress must be at most 200 characters',
    );

    // Editing the phone clears its error only.
    await user.type(within(dialog).getByLabelText('Phone'), '1');
    expect(within(dialog).queryByText(/10-digit Indian mobile/)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/within Hyderabad service area/)).toBeInTheDocument();
  });

  it('states the phone and notes rules under the fields, and checks the phone before sending', async () => {
    const calls = handlers([{ status: 201, body: {} }]);
    const { router } = renderWithProviders(<BoardPage />);
    await router.navigate('/?new=1');
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'New booking' });
    await screen.findByRole('option', { name: /CityCare/ });

    const phone = within(dialog).getByLabelText('Phone');
    expect(phone).toHaveAccessibleDescription('10-digit mobile number starting with 6, 7, 8 or 9');
    expect(within(dialog).getByText('+91')).toBeInTheDocument(); // the fixed prefix
    expect(within(dialog).queryByLabelText(/Latitude|Longitude/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Random/ })).not.toBeInTheDocument();
    const notes = within(dialog).getByLabelText(/Notes/);
    expect(notes).toHaveAccessibleDescription('Up to 500 characters · 0 / 500');
    expect(notes).toHaveAttribute('maxLength', '500');
    await user.type(notes, 'Gate 2');
    await user.type(within(dialog).getByLabelText(/Pickup address or landmark/), 'Opp. JNTU');
    expect(notes).toHaveAccessibleDescription('Up to 500 characters · 6 / 500');

    await fillValid(user, dialog);
    await user.clear(phone);
    await user.type(phone, '58480 22211'); // starts with 5: not a mobile number
    await user.click(within(dialog).getByRole('button', { name: 'Create booking' }));
    expect(phone).toHaveAccessibleDescription(
      'phone must be a valid 10-digit Indian mobile number',
    );
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    // Only digits go in, at most 10; a pasted number loses its +91 or 0.
    await user.clear(phone);
    await user.type(phone, 'ab98480-222119');
    expect(phone).toHaveValue('9848022211');
    await user.clear(phone);
    await user.paste('+91 98480-22211');
    expect(phone).toHaveValue('9848022211');

    // The chosen area shows in its box and its centre is sent as the pickup.
    expect(within(dialog).getByLabelText('Pickup area')).toHaveDisplayValue('Kukatpally');
    await user.click(within(dialog).getByRole('button', { name: 'Create booking' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
        phone: '+919848022211',
        pickup: { latitude: 17.4948, longitude: 78.3996 },
        pickupAddress: 'Opp. JNTU',
        notes: 'Gate 2',
      }),
    );
  });

  it('checks required fields before sending anything', async () => {
    const calls = handlers([{ status: 201, body: {} }]);
    const { router } = renderWithProviders(<BoardPage />);
    await router.navigate('/?new=1');
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'New booking' });
    await user.click(within(dialog).getByRole('button', { name: 'Create booking' }));

    expect(within(dialog).getByRole('alert')).toHaveTextContent('5 fields need fixing.');
    expect(within(dialog).getByText('patientName is required')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('on POSSIBLE_DUPLICATE asks, then resends with confirmNewIncident and assigns', async () => {
    const existing = makeBooking({ patientName: 'Ravi Kumar' });
    const created = detailOf(makeBooking({ patientName: 'Ravi Kumar' }));
    const calls = handlers([
      {
        status: 409,
        body: {
          error: {
            code: 'POSSIBLE_DUPLICATE',
            message: 'This caller already has an active booking within 200 m.',
            details: {
              duplicates: [
                {
                  id: existing.id,
                  patientName: 'Ravi Kumar',
                  status: 'requested',
                  pickup: existing.pickup,
                  createdAt: existing.createdAt,
                  distanceMeters: 140,
                },
              ],
            },
          },
        },
      },
      { status: 201, body: created },
    ]);
    const { router } = renderWithProviders(<BoardPage />);
    await router.navigate('/?new=1');
    const user = userEvent.setup();
    const form = await screen.findByRole('dialog', { name: 'New booking' });
    await screen.findByRole('option', { name: /CityCare/ });
    await fillValid(user, form);
    await user.click(within(form).getByRole('button', { name: 'Create booking' }));

    const dup = await screen.findByRole('dialog', { name: 'This may be the same emergency' });
    expect(dup).toHaveTextContent('140 m from this pickup');
    expect(within(dup).getByRole('link', { name: 'View existing booking' })).toHaveAttribute(
      'href',
      `/bookings/${existing.id}`,
    );
    await user.click(within(dup).getByRole('button', { name: 'Create anyway' }));

    expect(await screen.findByRole('status')).toHaveTextContent('TS09EA1012 (ALS) to Ravi Kumar');
    const posts = calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/bookings');
    expect(posts).toHaveLength(2);
    expect(posts[0]!.body).toEqual({
      patientName: 'Ravi Kumar',
      phone: '+919848022211',
      pickup: { latitude: 17.4948, longitude: 78.3996 },
      hospitalId: hospitals[0]!.id,
      priority: 'critical',
    });
    expect(posts[1]!.body).toMatchObject({ confirmNewIncident: true });
    expect(calls.some((c) => c.url.pathname === `/api/v1/bookings/${created.id}/assign`)).toBe(
      true,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
