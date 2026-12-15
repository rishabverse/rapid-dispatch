import { z } from 'zod';
import { AMBULANCE_STATUSES, AMBULANCE_TYPES } from '../../types/enums.js';

/** GET /ambulances?status=available&type=ALS (both optional). */
export const ListAmbulancesQuery = z.strictObject({
  status: z
    .enum(AMBULANCE_STATUSES, {
      error: `status must be one of ${AMBULANCE_STATUSES.join(', ')}`,
    })
    .optional(),
  type: z
    .enum(AMBULANCE_TYPES, { error: `type must be one of ${AMBULANCE_TYPES.join(', ')}` })
    .optional(),
});
export type ListAmbulancesQuery = z.output<typeof ListAmbulancesQuery>;
