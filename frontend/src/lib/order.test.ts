import { describe, expect, it } from 'vitest';
import { makeBooking } from '../test/utils';
import { orderColumn } from './order';

const at = (hhmm: string) => `2026-12-16T${hhmm}:00.000Z`;

describe('orderColumn', () => {
  it('puts critical requests first, each priority first-come first-served', () => {
    const cards = [
      makeBooking({ patientName: 'normal 10:00', priority: 'normal', createdAt: at('10:00') }),
      makeBooking({ patientName: 'critical 10:05', priority: 'critical', createdAt: at('10:05') }),
      makeBooking({ patientName: 'urgent 09:00', priority: 'urgent', createdAt: at('09:00') }),
      makeBooking({ patientName: 'critical 10:01', priority: 'critical', createdAt: at('10:01') }),
      makeBooking({ patientName: 'normal 09:30', priority: 'normal', createdAt: at('09:30') }),
    ];
    expect(orderColumn('requested', cards).map((b) => b.patientName)).toEqual([
      'critical 10:01',
      'critical 10:05',
      'urgent 09:00',
      'normal 09:30',
      'normal 10:00',
    ]);
  });

  it('puts critical first in every other column, most recent change first within a priority', () => {
    const cards = [
      makeBooking({ patientName: 'normal 10:20', priority: 'normal', updatedAt: at('10:20') }),
      makeBooking({ patientName: 'critical 10:00', priority: 'critical', updatedAt: at('10:00') }),
      makeBooking({ patientName: 'urgent 10:10', priority: 'urgent', updatedAt: at('10:10') }),
      makeBooking({ patientName: 'critical 10:15', priority: 'critical', updatedAt: at('10:15') }),
    ];
    for (const status of ['assigned', 'en_route', 'at_pickup', 'to_hospital'] as const) {
      expect(orderColumn(status, cards).map((b) => b.patientName)).toEqual([
        'critical 10:15',
        'critical 10:00',
        'urgent 10:10',
        'normal 10:20',
      ]);
    }
  });
});
