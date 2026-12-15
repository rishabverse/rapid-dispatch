import { describe, expect, it } from 'vitest';
import { haversineKm } from '../../src/domain/geo.js';
import { etaMinutes } from '../../src/domain/eta.js';

const CHARMINAR = { latitude: 17.3616, longitude: 78.4747 };
const GACHIBOWLI = { latitude: 17.4401, longitude: 78.3489 };

describe('haversineKm', () => {
  // T-16
  it('Charminar -> Gachibowli is about 16 km', () => {
    expect(haversineKm(CHARMINAR, GACHIBOWLI)).toBeGreaterThan(15.5);
    expect(haversineKm(CHARMINAR, GACHIBOWLI)).toBeLessThan(16.5);
  });

  it('is 0 for the same point', () => {
    expect(haversineKm(CHARMINAR, CHARMINAR)).toBe(0);
  });

  it('is symmetric', () => {
    expect(haversineKm(CHARMINAR, GACHIBOWLI)).toBeCloseTo(haversineKm(GACHIBOWLI, CHARMINAR), 9);
  });

  it('one degree of latitude is about 111.2 km', () => {
    const d = haversineKm({ latitude: 17, longitude: 78 }, { latitude: 18, longitude: 78 });
    expect(d).toBeCloseTo(111.19, 1);
  });
});

describe('etaMinutes', () => {
  // T-17
  it('never goes below 2 minutes', () => {
    expect(etaMinutes(0)).toBe(2);
    expect(etaMinutes(0.1)).toBe(2);
  });

  it('applies road factor 1.4 at 25 km/h and rounds up', () => {
    // 10 km x 1.4 / 25 km/h = 0.56 h = 33.6 min -> 34
    expect(etaMinutes(10)).toBe(34);
    // 5 km -> 16.8 min -> 17
    expect(etaMinutes(5)).toBe(17);
  });

  it('uses the given speed and road factor', () => {
    // 10 km x 1.0 / 60 km/h = 10 min exactly
    expect(etaMinutes(10, { avgSpeedKmh: 60, roadFactor: 1 })).toBe(10);
  });

  it('rejects impossible input', () => {
    expect(() => etaMinutes(-1)).toThrow(RangeError);
    expect(() => etaMinutes(Number.NaN)).toThrow(RangeError);
    expect(() => etaMinutes(5, { avgSpeedKmh: 0, roadFactor: 1.4 })).toThrow(RangeError);
  });
});
