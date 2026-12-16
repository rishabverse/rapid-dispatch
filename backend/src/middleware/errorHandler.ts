import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError, notFound } from '../shared/errors.js';
import type { ApiErrorBody } from '../types/api.js';

/** Unknown routes become a 404 in the standard envelope. */
export const routeNotFound: RequestHandler = (req, _res, next) => {
  next(notFound('ROUTE_NOT_FOUND', `No route for ${req.method} ${req.originalUrl.split('?')[0]}`));
};

/** Errors that Express's JSON body parser tags with a `type`. */
function bodyParserError(err: unknown): AppError | null {
  const type = (err as { type?: unknown } | null)?.type;
  if (type === 'entity.parse.failed') {
    return new AppError(400, 'VALIDATION_ERROR', 'Body is not valid JSON.');
  }
  if (type === 'entity.too.large') {
    return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  }
  return null;
}

/**
 * The single place where errors become HTTP responses (scoping doc 7.1/7.2).
 * Expected errors keep their code and message; anything else is a 500 with a
 * generic message, and the real error goes only to the server log.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const known = err instanceof AppError ? err : bodyParserError(err);
  if (!known) {
    console.error(`[api] unhandled error on ${req.method} ${req.originalUrl}`, err);
  }

  const e = known ?? new AppError(500, 'INTERNAL_ERROR', 'Something went wrong.');
  const body: ApiErrorBody = {
    error: { code: e.code, message: e.message, ...(e.details && { details: e.details }) },
  };
  res.status(e.status).json(body);
};
