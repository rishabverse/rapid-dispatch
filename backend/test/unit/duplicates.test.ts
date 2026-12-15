import { describe, expect, it } from 'vitest';
import {
  DUPLICATE_RADIUS_METERS,
  findPossibleDuplicates,
  type CallerActiveBooking,
} from '../../src/domain/duplicates.js';

const PICKUP = { latitude: 17.4401, longitude: 78.3489 };
/** Exact metres per degree of latitude for the 6371 km Earth radius used by haversineKm. */
const M_PER_DEGREE = (6371_000 * Math.PI) / 180;

function existing(id: string, metresNorth: number): CallerActiveBooking {
  return {
    id,
    patientName: 'Ravi Kumar',
    status: 'requested',
    pickup: { latitude: PICKUP.latitude + metresNorth / M_PER_DEGREE, longitude: PICKUP.longitude },
    createdAt: '2026-12-16T10:00:00.000Z',
  };
}

describe('findPossibleDuplicates', () => {
  it('uses a 200 m radius by default', () => {
    expect(DUPLICATE_RADIUS_METERS).toBe(200);
  });

  it('flags an active booking at the same spot', () => {
    expect(findPossibleDuplicates(PICKUP, [existing('a', 0)])).toEqual([
      { ...existing('a', 0), distanceMeters: 0 },
    ]);
  });

  it('includes the 200 m boundary and excludes anything beyond it', () => {
    const result = findPossibleDuplicates(PICKUP, [existing('edge', 200), existing('far', 201)]);
    expect(result.map((d) => d.id)).toEqual(['edge']);
  });

  it('ignores the same caller at a different location', () => {
    expect(findPossibleDuplicates(PICKUP, [existing('elsewhere', 5_000)])).toEqual([]);
  });

  it('returns nothing when the caller has no active bookings', () => {
    expect(findPossibleDuplicates(PICKUP, [])).toEqual([]);
  });

  it('lists several matches nearest first, with rounded distances', () => {
    const result = findPossibleDuplicates(PICKUP, [existing('b', 150.4), existing('a', 20)]);
    expect(result.map((d) => [d.id, d.distanceMeters])).toEqual([
      ['a', 20],
      ['b', 150],
    ]);
  });

  it('accepts a custom radius', () => {
    expect(findPossibleDuplicates(PICKUP, [existing('a', 80)], 50)).toEqual([]);
  });
});
