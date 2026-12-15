import { afterEach, describe, expect, it, vi } from 'vitest';
import { duplicatesOf, listBookings } from './bookings';
import { API_ORIGIN, API_URL, ApiError, request } from './client';

function respond(status: number, body: unknown, statusText = '') {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  // A fresh Response per call: a body can only be read once.
  return vi.fn(
    async (_url: URL, _init?: RequestInit & { headers: Record<string, string> }) =>
      new Response(text, { status, statusText }),
  );
}

async function caught(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    return err as ApiError;
  }
  throw new Error('expected the call to fail');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('request', () => {
  it('returns the parsed body and sends JSON with the right headers', async () => {
    const fetchMock = respond(201, { id: 'b1' });
    vi.stubGlobal('fetch', fetchMock);

    await expect(request('/bookings', { method: 'POST', body: { a: 1 } })).resolves.toEqual({
      id: 'b1',
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_URL}/bookings`);
    expect(String(url)).toBe(`${API_ORIGIN}/api/v1/bookings`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"a":1}');
    expect(init?.headers['Content-Type']).toBe('application/json');
  });

  it('drops empty query values and encodes the rest', async () => {
    const fetchMock = respond(200, { data: [], pagination: {} });
    vi.stubGlobal('fetch', fetchMock);

    await listBookings({ active: true, priority: ['critical', 'urgent'], q: '  +91 98480 ' });
    await listBookings({ q: '   ' });

    const first = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(first.pathname).toBe('/api/v1/bookings');
    expect(Object.fromEntries(first.searchParams)).toEqual({
      active: 'true',
      priority: 'critical,urgent',
      q: '+91 98480',
    });
    const second = new URL(String(fetchMock.mock.calls[1]![0]));
    expect(second.search).toBe('');
  });

  it('turns the error envelope into an ApiError with field errors', async () => {
    vi.stubGlobal(
      'fetch',
      respond(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request body is invalid.',
          details: { fields: { phone: 'phone must be a valid 10-digit Indian mobile number' } },
        },
      }),
    );

    const err = await caught(request('/bookings', { method: 'POST', body: {} }));
    expect(err.status).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.message).toBe('Request body is invalid.');
    expect(err.fields).toEqual({ phone: 'phone must be a valid 10-digit Indian mobile number' });
  });

  it('reads the duplicates out of a 409 POSSIBLE_DUPLICATE', async () => {
    const duplicate = {
      id: 'b0',
      patientName: 'Ravi Kumar',
      status: 'requested',
      pickup: { latitude: 17.49, longitude: 78.39 },
      createdAt: '2026-12-16T10:00:00.000Z',
      distanceMeters: 140,
    };
    vi.stubGlobal(
      'fetch',
      respond(409, {
        error: { code: 'POSSIBLE_DUPLICATE', message: 'dup', details: { duplicates: [duplicate] } },
      }),
    );

    const err = await caught(request('/bookings', { method: 'POST', body: {} }));
    expect(duplicatesOf(err)).toEqual([duplicate]);
    expect(err.fields).toEqual({});
    expect(duplicatesOf(new Error('other'))).toEqual([]);
  });

  it('reports an unreachable API as NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    const err = await caught(request('/bookings'));
    expect(err.status).toBe(0);
    expect(err.isNetworkError).toBe(true);
  });

  it('reports a non-envelope error body as UNEXPECTED_RESPONSE', async () => {
    vi.stubGlobal('fetch', respond(502, '<html>Bad gateway</html>', 'Bad Gateway'));

    const err = await caught(request('/bookings'));
    expect(err.code).toBe('UNEXPECTED_RESPONSE');
    expect(err.message).toBe('The API answered 502 Bad Gateway.');
  });

  it('rethrows an abort instead of calling it a network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('The operation was aborted.', 'AbortError')),
    );
    await expect(request('/bookings')).rejects.toMatchObject({ name: 'AbortError' });
  });
});
