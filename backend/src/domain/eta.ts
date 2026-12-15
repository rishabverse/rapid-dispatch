export interface EtaOptions {
  /** Average urban emergency speed. */
  avgSpeedKmh: number;
  /** Roads wind: real route length is roughly this multiple of the straight line. */
  roadFactor: number;
}

export const DEFAULT_ETA_OPTIONS: Readonly<EtaOptions> = { avgSpeedKmh: 25, roadFactor: 1.4 };

const MIN_ETA_MINUTES = 2;

/**
 * Rough ETA from straight-line distance (F-20, scoping doc 6.6):
 * ceil(distance x roadFactor / avgSpeed x 60), never below 2 minutes.
 * An estimate only; real routing/traffic is future work.
 */
export function etaMinutes(distanceKm: number, options: EtaOptions = DEFAULT_ETA_OPTIONS): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new RangeError(`distanceKm must be a finite number >= 0, got ${distanceKm}`);
  }
  if (!(options.avgSpeedKmh > 0) || !(options.roadFactor > 0)) {
    throw new RangeError('avgSpeedKmh and roadFactor must be > 0');
  }
  const minutes = Math.ceil(((distanceKm * options.roadFactor) / options.avgSpeedKmh) * 60);
  return Math.max(MIN_ETA_MINUTES, minutes);
}
