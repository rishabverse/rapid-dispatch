import type { RequestHandler } from 'express';
import { AppError } from '../shared/errors.js';

/**
 * A request that carries a body must declare it as JSON, otherwise 415.
 * Requests without a body (e.g. POST /bookings/:id/assign) pass through.
 */
export const requireJson: RequestHandler = (req, _res, next) => {
  const hasBody =
    req.headers['transfer-encoding'] !== undefined ||
    Number(req.headers['content-length'] ?? 0) > 0;
  if (hasBody && !req.is('application/json')) {
    next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the body as application/json.'));
    return;
  }
  next();
};
