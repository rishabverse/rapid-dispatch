import type { DailySummary } from '../types/api';
import { request } from './client';

/** GET /reports/daily-summary for one IST calendar day (YYYY-MM-DD). */
export function getDailySummary(date: string, signal?: AbortSignal) {
  return request<DailySummary>('/reports/daily-summary', { signal, query: { date } });
}
