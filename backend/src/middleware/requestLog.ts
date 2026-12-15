import type { RequestHandler } from 'express';

/**
 * One line per request: method, path, status, duration. Bodies are never
 * logged, so patient names and phone numbers stay out of the logs.
 */
export const requestLog: RequestHandler = (req, res, next) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`[api] ${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(0)}ms`);
  });
  next();
};
