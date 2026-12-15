import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { API_PREFIX } from '../api/client';
import type { Ambulance, Booking, BookingDetail, DailySummary, Hospital } from '../types/api';

/**
 * Renders `ui` as the route `path` (starting at `initialPath`, default `path`)
 * inside a fresh QueryClient (no retries) and a memory router.
 */
export function renderWithProviders(
  ui: ReactElement,
  {
    path = '/',
    initialPath = path,
    routes = [],
  }: {
    path?: string;
    initialPath?: string;
    routes?: { path: string; element: ReactElement }[];
  } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter([{ path, element: ui }, ...routes], {
    initialEntries: [initialPath],
  });
  return {
    client,
    router,
    ...render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  };
}

export interface MockCall {
  method: string;
  url: URL;
  body: unknown;
}

type Handler = (call: MockCall) => { status?: number; body: unknown } | undefined;

/**
 * Stubs fetch with a list of handlers tried in order; the first that returns
 * a response wins. Unhandled calls fail the test loudly. Returns the call log.
 */
export function mockApi(...handlers: Handler[]): MockCall[] {
  const calls: MockCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = new URL(String(input));
      const call: MockCall = {
        method: init?.method ?? 'GET',
        url,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      for (const handler of handlers) {
        const res = handler(call);
        if (res) return new Response(JSON.stringify(res.body), { status: res.status ?? 200 });
      }
      throw new Error(`Unhandled ${call.method} ${url.pathname}${url.search}`);
    }),
  );
  return calls;
}

/** Handler for `METHOD /path`: the path after the API prefix, e.g. `/bookings`. */
export function on(
  method: string,
  pathname: string,
  respond: (call: MockCall) => { status?: number; body: unknown },
): Handler {
  return (call) =>
    call.method === method && call.url.pathname === API_PREFIX + pathname
      ? respond(call)
      : undefined;
}

// ---------- fixtures (seed-like data) ----------

export const hospitals: Hospital[] = [
  {
    id: 'a1b2c3d4-0000-4000-8000-000000000001',
    name: 'CityCare Hospital',
    area: 'Gachibowli',
    location: { latitude: 17.4433, longitude: 78.361 },
  },
  {
    id: 'a1b2c3d4-0000-4000-8000-000000000002',
    name: 'Lakeview Medical Centre',
    area: 'Banjara Hills',
    location: { latitude: 17.4156, longitude: 78.4347 },
  },
];

let seq = 0;
export function makeBooking(overrides: Partial<Booking> = {}): Booking {
  seq += 1;
  const id = `${String(seq).padStart(8, '0')}-0000-4000-8000-000000000000`;
  return {
    id,
    patientName: `Patient ${seq}`,
    phone: '+919848022211',
    pickup: { latitude: 17.4948, longitude: 78.3996 },
    pickupAddress: null,
    pickupArea: 'Kukatpally',
    priority: 'normal',
    status: 'requested',
    hospital: { id: hospitals[0]!.id, name: hospitals[0]!.name },
    ambulance: null,
    distanceKm: null,
    etaMinutes: null,
    notes: null,
    noAmbulanceSince: null,
    createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

export function detailOf(booking: Booking, history: BookingDetail['history'] = []): BookingDetail {
  return { ...booking, history, notifications: [] };
}

export function makeAmbulance(overrides: Partial<Ambulance> = {}): Ambulance {
  return {
    id: `amb-${Math.random().toString(16).slice(2, 10)}`,
    vehicleNumber: 'TS09EA1001',
    type: 'ALS',
    status: 'available',
    location: { latitude: 17.4401, longitude: 78.3489 },
    locationArea: 'Gachibowli',
    baseArea: 'Gachibowli',
    currentBookingId: null,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

export function page<T>(data: T[]) {
  return { data, pagination: { page: 1, pageSize: 100, total: data.length, totalPages: 1 } };
}

/** A daily summary; by default an empty day, dated by the request when served by summaryHandler. */
export function makeSummary(overrides: Partial<DailySummary> = {}): DailySummary {
  return {
    date: '2026-12-14',
    timezone: 'Asia/Kolkata',
    totalBookings: 0,
    byStatus: {
      requested: 0,
      assigned: 0,
      en_route: 0,
      at_pickup: 0,
      to_hospital: 0,
      completed: 0,
      cancelled: 0,
    },
    byPriority: (['critical', 'urgent', 'normal'] as const).map((priority) => ({
      priority,
      bookings: 0,
      avgMinutesToPickup: null,
      pickupSample: 0,
    })),
    avgMinutesToPickup: null,
    pickupSample: 0,
    ...overrides,
  };
}

/** GET /reports/daily-summary answering `summary` for whatever day was asked. */
export function summaryHandler(summary: Partial<DailySummary> = {}) {
  return on('GET', '/reports/daily-summary', (call) => ({
    body: makeSummary({ date: call.url.searchParams.get('date') ?? undefined, ...summary }),
  }));
}
