import type { ErrorCode } from '../types/api.js';

/**
 * An expected, client-facing error. Thrown anywhere below the routes and
 * turned into the JSON error envelope by the error-handling middleware.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const notFound = (
  code: 'BOOKING_NOT_FOUND' | 'HOSPITAL_NOT_FOUND' | 'ROUTE_NOT_FOUND',
  message: string,
): AppError => new AppError(404, code, message);
