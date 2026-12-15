import { describe, expect, it } from 'vitest';
import { nearestArea } from '../../src/domain/areas.js';
import { HYDERABAD_AREAS } from '../../src/types/areas.js';

describe('nearestArea', () => {
  it('names each area from its own centre', () => {
    for (const area of HYDERABAD_AREAS) expect(nearestArea(area)).toBe(area.name);
  });

  it('picks the closest centre for a point between areas', () => {
    // JNTU, Kukatpally: ~1 km from the Kukatpally centre, ~4 km from Kondapur.
    expect(nearestArea({ latitude: 17.4933, longitude: 78.3915 })).toBe('Kukatpally');
    // Near Charminar's centre, well south of Banjara Hills.
    expect(nearestArea({ latitude: 17.36, longitude: 78.47 })).toBe('Charminar');
  });
});
