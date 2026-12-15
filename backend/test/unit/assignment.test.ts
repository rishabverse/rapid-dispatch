import { describe, expect, it } from 'vitest';
import type { AmbulanceType, BookingPriority } from '../../src/types/enums.js';
import { selectAmbulance, type AmbulanceCandidate } from '../../src/domain/assignment.js';

/** Pickup in central Hyderabad. */
const PICKUP = { latitude: 17.385, longitude: 78.4867 };
/** Exact km per degree of latitude for the 6371 km Earth radius used by haversineKm. */
const KM_PER_DEGREE = (6371 * Math.PI) / 180;

function unit(vehicleNumber: string, type: AmbulanceType, kmNorth: number): AmbulanceCandidate {
  return {
    id: `id-${vehicleNumber}`,
    vehicleNumber,
    type,
    latitude: PICKUP.latitude + kmNorth / KM_PER_DEGREE,
    longitude: PICKUP.longitude,
  };
}

const booking = (priority: BookingPriority) => ({ priority, pickup: PICKUP });

describe('selectAmbulance', () => {
  // T-10
  it('critical: chooses an ALS even when a BLS is nearer', () => {
    const result = selectAmbulance(booking('critical'), [
      unit('TS09EA0001', 'BLS', 1),
      unit('TS09EA0002', 'ALS', 8),
    ]);
    expect(result?.ambulance.vehicleNumber).toBe('TS09EA0002');
    expect(result?.selectionReason).toBe('ALS preferred for critical');
    expect(result?.distanceKm).toBeCloseTo(8, 1);
  });

  it('critical: chooses the nearest of several ALS', () => {
    const result = selectAmbulance(booking('critical'), [
      unit('TS09EA0001', 'ALS', 9),
      unit('TS09EA0002', 'ALS', 3),
      unit('TS09EA0003', 'ALS', 5),
    ]);
    expect(result?.ambulance.vehicleNumber).toBe('TS09EA0002');
  });

  // T-11
  it('critical: falls back to the nearest BLS when no ALS is free', () => {
    const result = selectAmbulance(booking('critical'), [
      unit('TS09EA0001', 'BLS', 6),
      unit('TS09EA0002', 'BLS', 2),
    ]);
    expect(result?.ambulance.vehicleNumber).toBe('TS09EA0002');
    expect(result?.selectionReason).toBe('No ALS free, fell back to BLS');
  });

  // T-12
  it('normal: chooses a BLS even when an ALS is nearer (ALS protected)', () => {
    const result = selectAmbulance(booking('normal'), [
      unit('TS09EA0001', 'ALS', 1),
      unit('TS09EA0002', 'BLS', 7),
    ]);
    expect(result?.ambulance.vehicleNumber).toBe('TS09EA0002');
    expect(result?.selectionReason).toMatch(/Nearest BLS for normal/);
  });

  // T-13
  it('urgent: takes the nearest ALS when only ALS are free', () => {
    const result = selectAmbulance(booking('urgent'), [
      unit('TS09EA0001', 'ALS', 4),
      unit('TS09EA0002', 'ALS', 2),
    ]);
    expect(result?.ambulance.vehicleNumber).toBe('TS09EA0002');
    expect(result?.selectionReason).toBe('No BLS free, fell back to ALS');
  });

  // T-14
  it('returns null when there are no candidates', () => {
    expect(selectAmbulance(booking('critical'), [])).toBeNull();
    expect(selectAmbulance(booking('normal'), [])).toBeNull();
  });

  // T-15
  it('breaks a distance tie by lower vehicle number, whatever the input order', () => {
    const a = unit('TS09EA0007', 'BLS', 3);
    const b = unit('TS09EA0003', 'BLS', 3);
    expect(selectAmbulance(booking('normal'), [a, b])?.ambulance.vehicleNumber).toBe('TS09EA0003');
    expect(selectAmbulance(booking('normal'), [b, a])?.ambulance.vehicleNumber).toBe('TS09EA0003');
  });

  it('treats distances within 1 m as a tie', () => {
    const a = unit('TS09EA0002', 'BLS', 3);
    const b = unit('TS09EA0001', 'BLS', 3.0004); // 0.4 m farther
    expect(selectAmbulance(booking('normal'), [a, b])?.ambulance.vehicleNumber).toBe('TS09EA0001');
  });

  it('does not mutate the candidate list', () => {
    const candidates = [unit('TS09EA0002', 'BLS', 5), unit('TS09EA0001', 'BLS', 1)];
    const copy = structuredClone(candidates);
    selectAmbulance(booking('normal'), candidates);
    expect(candidates).toEqual(copy);
  });
});
