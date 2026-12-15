import type { ApiErrorBody, ErrorCode } from '../types/api';

/** Where the API server is (origin only, e.g. https://api.example.com). */
export const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(
  /\/+$/,
  '',
);

/** API version this client speaks; every request path goes under it. */
export const API_PREFIX = '/api/v1';

export const API_URL = API_ORIGIN + API_PREFIX;

/** Codes the client adds on top of the API's own: no response, or a body we can't read. */
export type ClientErrorCode = 'NETWORK_ERROR' | 'UNEXPECTED_RESPONSE';

/**
 * Every failed call throws this. For API errors, `code`, `message` and
 * `details` come straight from the error envelope `{ error: { ... } }`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | ClientErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    status: number,
    code: ErrorCode | ClientErrorCode,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Field errors of a 400 (`details.fields`), keyed by dotted path, e.g. "pickup" or "phone". */
  get fields(): Record<string, string> {
    const fields = this.details.fields;
    if (typeof fields !== 'object' || fields === null) return {};
    return Object.fromEntries(
      Object.entries(fields).filter((e): e is [string, string] => typeof e[1] === 'string'),
    );
  }

  /** True when the API could not be reached at all (server down, offline, CORS). */
  get isNetworkError(): boolean {
    return this.code === 'NETWORK_ERROR';
  }
}

function isErrorBody(body: unknown): body is ApiErrorBody {
  if (typeof body !== 'object' || body === null || !('error' in body)) return false;
  const error = (body as { error: unknown }).error;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
}

/** Calls the API and returns the parsed JSON body, or throws ApiError. */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = new URL(API_URL + path);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the RapidDispatch API.');
  }

  const text = await response.text();
  let body: unknown = undefined;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
  }

  if (response.ok) {
    if (text && body === undefined) {
      throw new ApiError(
        response.status,
        'UNEXPECTED_RESPONSE',
        'The API sent a response that is not JSON.',
      );
    }
    return body as T;
  }
  if (isErrorBody(body)) {
    const { code, message, details } = body.error;
    throw new ApiError(response.status, code, message, details);
  }
  throw new ApiError(
    response.status,
    'UNEXPECTED_RESPONSE',
    `The API answered ${response.status} ${response.statusText}`.trim() + '.',
  );
}
