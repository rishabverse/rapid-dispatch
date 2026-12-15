import { ERROR_CODES } from '../types/api.js';
import {
  AMBULANCE_STATUSES,
  AMBULANCE_TYPES,
  BOOKING_PRIORITIES,
  BOOKING_STATUSES,
} from '../types/enums.js';

/**
 * OpenAPI 3.1 description of the API, served at /openapi.json and rendered by
 * Swagger UI at /docs. Enums come from src/types/enums.ts so they cannot drift;
 * test/integration/docs.test.ts fails if a route is added without documenting it.
 */

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: object, example?: unknown) => ({
  'application/json': { schema, ...(example !== undefined && { example }) },
});
const errorResponse = (description: string, example: object) => ({
  description,
  content: json(ref('Error'), example),
});

const uuid = { type: 'string', format: 'uuid' };
const isoDate = { type: 'string', format: 'date-time' };
const nullable = (schema: object) => ({ anyOf: [schema, { type: 'null' }] });

/** CityCare Hospital: seeded with a fixed id, so "Try it out" works as is. */
const EXAMPLE_HOSPITAL_ID = 'a1b2c3d4-0000-4000-8000-000000000001';

const exampleBooking = {
  id: '7c1d5e2a-9b4f-4e8a-a1c3-2f6d8e9b0a11',
  patientName: 'Ravi Kumar',
  phone: '+919876543210',
  pickup: { latitude: 17.4401, longitude: 78.3489 },
  pickupAddress: 'Near DLF gate 1',
  pickupArea: 'Gachibowli',
  priority: 'critical',
  status: 'requested',
  hospital: { id: EXAMPLE_HOSPITAL_ID, name: 'CityCare Hospital' },
  ambulance: null,
  distanceKm: null,
  etaMinutes: null,
  notes: 'Chest pain, conscious',
  noAmbulanceSince: null,
  createdAt: '2026-12-15T10:21:04.000Z',
  updatedAt: '2026-12-15T10:21:04.000Z',
};

const bookingIdParam = {
  name: 'id',
  in: 'path',
  required: true,
  description: 'Booking id (UUID).',
  schema: uuid,
};

const csvParam = (name: string, values: readonly string[], description: string) => ({
  name,
  in: 'query',
  required: false,
  description: `${description} Comma-separated subset of: ${values.join(', ')}.`,
  schema: { type: 'string' },
  example: values.slice(0, 2).join(','),
});

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'RapidDispatch API',
    version: '0.1.0',
    description:
      'Ambulance booking and dispatch for one city (Hyderabad). Made-up data only.\n\n' +
      'Every error uses one envelope: `{ "error": { "code", "message", "details?" } }`.',
  },
  servers: [{ url: '/api/v1', description: 'This server, API version 1' }],
  tags: [
    { name: 'Bookings', description: 'Create, list and track bookings' },
    { name: 'Fleet', description: 'Ambulances and hospitals' },
    { name: 'Reports', description: 'Daily figures for the control room' },
    { name: 'System' },
  ],
  paths: {
    '/health': {
      // Unversioned: served at the root, not under /api/v1.
      servers: [{ url: '/', description: 'This server' }],
      get: {
        tags: ['System'],
        summary: 'Liveness and database ping',
        responses: {
          '200': {
            description: 'API and database are up',
            content: json(ref('Health'), { status: 'ok', db: 'up' }),
          },
          '503': {
            description: 'Database unreachable',
            content: json(ref('Health'), { status: 'unavailable', db: 'down' }),
          },
        },
      },
    },
    '/bookings': {
      post: {
        tags: ['Bookings'],
        summary: 'Create a booking',
        description:
          'Creates a booking in status `requested` with its first history row. ' +
          'Assignment is a separate step. Get a `hospitalId` from `GET /hospitals`.\n\n' +
          '**Duplicate check:** if the same phone already has an active booking within 200 m, ' +
          'the API answers 409 `POSSIBLE_DUPLICATE` (try executing the example twice). ' +
          'Send `"confirmNewIncident": true` to create anyway.',
        requestBody: {
          required: true,
          content: json(ref('CreateBookingRequest'), {
            patientName: 'Ravi Kumar',
            phone: '98765 43210',
            pickup: { latitude: 17.4401, longitude: 78.3489 },
            hospitalId: EXAMPLE_HOSPITAL_ID,
            priority: 'critical',
            notes: 'Chest pain, conscious',
          }),
        },
        responses: {
          '201': {
            description: 'Created. `Location` header points to the new booking.',
            headers: {
              Location: {
                schema: { type: 'string' },
                example: `/api/v1/bookings/${exampleBooking.id}`,
              },
            },
            content: json(ref('BookingDetail'), {
              ...exampleBooking,
              history: [
                {
                  fromStatus: null,
                  toStatus: 'requested',
                  ambulanceId: null,
                  reason: null,
                  changedAt: exampleBooking.createdAt,
                },
              ],
              notifications: [],
            }),
          },
          '400': errorResponse('Invalid body: one message per field', {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Request body is invalid.',
              details: {
                fields: {
                  phone: 'phone must be a valid 10-digit Indian mobile number',
                  pickup: 'pickup must be within Hyderabad service area',
                },
              },
            },
          }),
          '404': errorResponse('Unknown hospital', {
            error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital … does not exist.' },
          }),
          '409': errorResponse(
            'Possible duplicate: same phone has an active booking within 200 m. ' +
              'Resend with confirmNewIncident: true to create anyway.',
            {
              error: {
                code: 'POSSIBLE_DUPLICATE',
                message:
                  'This caller already has an active booking within 200 m. Resend with ' +
                  '"confirmNewIncident": true if this is a different patient or incident.',
                details: {
                  duplicates: [
                    {
                      id: exampleBooking.id,
                      patientName: 'Ravi Kumar',
                      status: 'requested',
                      pickup: { latitude: 17.4401, longitude: 78.3489 },
                      createdAt: exampleBooking.createdAt,
                      distanceMeters: 0,
                    },
                  ],
                },
              },
            },
          ),
          '413': errorResponse('Body over 10 kb', {
            error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' },
          }),
          '415': errorResponse('Body is not JSON', {
            error: {
              code: 'UNSUPPORTED_MEDIA_TYPE',
              message: 'Send the body as application/json.',
            },
          }),
        },
      },
      get: {
        tags: ['Bookings'],
        summary: 'List bookings',
        description: 'Sorted critical → urgent → normal, then oldest first. Offset pagination.',
        parameters: [
          csvParam('status', BOOKING_STATUSES, 'Filter by status.'),
          csvParam('priority', BOOKING_PRIORITIES, 'Filter by priority.'),
          {
            name: 'active',
            in: 'query',
            required: false,
            description: '`true`: only bookings that are not completed or cancelled (the board).',
            schema: { type: 'boolean' },
          },
          {
            name: 'q',
            in: 'query',
            required: false,
            description:
              'Search by patient name (contains, case-insensitive) or phone (digits only, so `98480 22211`, `+91 98480` and `9848022211` all match). Combines with the other filters.',
            schema: { type: 'string', minLength: 1, maxLength: 100 },
            example: 'ravi',
          },
          {
            name: 'page',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, default: 1 },
          },
          {
            name: 'pageSize',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          },
        ],
        responses: {
          '200': {
            description: 'One page of bookings',
            content: json(ref('BookingPage'), {
              data: [exampleBooking],
              pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
            }),
          },
          '400': errorResponse('Invalid query parameter', {
            error: {
              code: 'INVALID_QUERY',
              message: 'Query parameters are invalid.',
              details: { fields: { pageSize: 'pageSize must be a whole number from 1 to 100' } },
            },
          }),
        },
      },
    },
    '/bookings/{id}': {
      get: {
        tags: ['Bookings'],
        summary: 'Get one booking with its status history and patient SMS',
        description:
          '`notifications` lists the SMS the patient was sent: one the first time no ' +
          'ambulance is free, one when an ambulance is assigned and one when the trip ' +
          'completes (none for a cancellation). They are not ' +
          'stored: they are rebuilt from the status history with the same template the ' +
          'notification worker uses, so the text matches what the worker logged.',
        parameters: [bookingIdParam],
        responses: {
          '200': { description: 'The booking', content: json(ref('BookingDetail')) },
          '400': errorResponse('Malformed id', {
            error: {
              code: 'INVALID_ID',
              message: 'id must be a valid UUID.',
              details: { fields: { id: 'id must be a valid UUID' } },
            },
          }),
          '404': errorResponse('Unknown booking', {
            error: { code: 'BOOKING_NOT_FOUND', message: 'Booking … does not exist.' },
          }),
        },
      },
    },
    '/bookings/{id}/assign': {
      post: {
        tags: ['Bookings'],
        summary: 'Assign the nearest suitable ambulance',
        description:
          'No body. Critical → nearest **ALS**, else nearest BLS. Urgent / normal → nearest ' +
          '**BLS** (ALS kept free for critical calls), else nearest ALS. Straight-line ' +
          '(Haversine) distance; ties go to the lower vehicle number.\n\n' +
          'Race-safe: the booking and the available ambulances are row-locked in one ' +
          'transaction, so two dispatchers can never get the same ambulance, and a ' +
          'unique index in the database backs this up.',
        parameters: [bookingIdParam],
        responses: {
          '200': {
            description: 'Assigned. The booking plus how the ambulance was chosen.',
            content: json(ref('AssignResponse')),
          },
          '400': errorResponse('Malformed id', {
            error: { code: 'INVALID_ID', message: 'id must be a valid UUID.' },
          }),
          '404': errorResponse('Unknown booking', {
            error: { code: 'BOOKING_NOT_FOUND', message: 'Booking … does not exist.' },
          }),
          '409': errorResponse(
            'Not assignable: already assigned (`INVALID_TRANSITION`), no ambulance free ' +
              '(`NO_AMBULANCE_AVAILABLE`, booking stays requested), or a lost race ' +
              '(`AMBULANCE_ALREADY_ASSIGNED`).',
            {
              error: {
                code: 'INVALID_TRANSITION',
                message:
                  "Cannot assign: booking is 'assigned'. Only 'requested' bookings can be assigned.",
                details: {
                  from: 'assigned',
                  to: 'assigned',
                  allowedNext: ['en_route', 'cancelled'],
                },
              },
            },
          ),
        },
      },
    },
    '/bookings/{id}/status': {
      patch: {
        tags: ['Bookings'],
        summary: 'Move a booking to its next status, or cancel it',
        description:
          'Order: requested → assigned → en_route → at_pickup → to_hospital → completed. ' +
          'Cancel is allowed before to_hospital. `assigned` only via POST /assign. ' +
          'On completed or cancelled the ambulance becomes available again ' +
          '(on completion it moves to the hospital).',
        parameters: [bookingIdParam],
        requestBody: {
          required: true,
          content: json(ref('UpdateStatusRequest'), { status: 'en_route' }),
        },
        responses: {
          '200': {
            description: 'Updated booking with history',
            content: json(ref('BookingDetail')),
          },
          '400': errorResponse('Invalid body or id', {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Request body is invalid.',
              details: { fields: { reason: 'reason is only allowed when cancelling' } },
            },
          }),
          '404': errorResponse('Unknown booking', {
            error: { code: 'BOOKING_NOT_FOUND', message: 'Booking … does not exist.' },
          }),
          '409': errorResponse(
            'Illegal move (`INVALID_TRANSITION`, with `allowedNext`) or `assigned` requested ' +
              '(`USE_ASSIGN_ENDPOINT`).',
            {
              error: {
                code: 'INVALID_TRANSITION',
                message: "Cannot move booking from 'assigned' to 'at_pickup'.",
                details: {
                  from: 'assigned',
                  to: 'at_pickup',
                  allowedNext: ['en_route', 'cancelled'],
                },
              },
            },
          ),
        },
      },
    },
    '/ambulances': {
      get: {
        tags: ['Fleet'],
        summary: 'List ambulances and their status',
        description: 'Whole fleet, sorted by vehicle number (no pagination: the fleet is small).',
        parameters: [
          {
            name: 'status',
            in: 'query',
            required: false,
            schema: { type: 'string', enum: [...AMBULANCE_STATUSES] },
          },
          {
            name: 'type',
            in: 'query',
            required: false,
            schema: { type: 'string', enum: [...AMBULANCE_TYPES] },
          },
        ],
        responses: {
          '200': {
            description: 'Ambulances',
            content: json({
              type: 'object',
              properties: { data: { type: 'array', items: ref('Ambulance') } },
            }),
          },
          '400': errorResponse('Invalid filter', {
            error: {
              code: 'INVALID_QUERY',
              message: 'Query parameters are invalid.',
              details: { fields: { type: 'type must be one of BLS, ALS' } },
            },
          }),
        },
      },
    },
    '/hospitals': {
      get: {
        tags: ['Fleet'],
        summary: 'List destination hospitals',
        description: 'Options for the create-booking form. Sorted by name.',
        responses: {
          '200': {
            description: 'Hospitals',
            content: json({
              type: 'object',
              properties: { data: { type: 'array', items: ref('Hospital') } },
            }),
          },
        },
      },
    },
    '/reports/daily-summary': {
      get: {
        tags: ['Reports'],
        summary: 'Daily summary',
        description:
          'Bookings created on one IST calendar day: how many are in each status now, per ' +
          'priority, and the average minutes from `requested` to the first `at_pickup` (from ' +
          'the status history). `pickupSample` says how many bookings that average covers; ' +
          'bookings that never reached pickup are left out, and the average is `null` without any.',
        parameters: [
          {
            name: 'date',
            in: 'query',
            required: false,
            description: 'IST calendar day as YYYY-MM-DD. Default: today (IST). Not in the future.',
            schema: { type: 'string', format: 'date' },
            example: '2026-12-16',
          },
        ],
        responses: {
          '200': {
            description: 'The day in figures',
            content: json(ref('DailySummary'), {
              date: '2026-12-16',
              timezone: 'Asia/Kolkata',
              totalBookings: 38,
              byStatus: {
                requested: 2,
                assigned: 2,
                en_route: 1,
                at_pickup: 1,
                to_hospital: 3,
                completed: 26,
                cancelled: 3,
              },
              byPriority: [
                { priority: 'critical', bookings: 9, avgMinutesToPickup: 8.1, pickupSample: 8 },
                { priority: 'urgent', bookings: 14, avgMinutesToPickup: 10.7, pickupSample: 12 },
                { priority: 'normal', bookings: 15, avgMinutesToPickup: 13.8, pickupSample: 11 },
              ],
              avgMinutesToPickup: 11.1,
              pickupSample: 31,
            }),
          },
          '400': errorResponse('Bad or future date', {
            error: {
              code: 'INVALID_QUERY',
              message: 'Query parameters are invalid.',
              details: { fields: { date: 'date must be a real calendar date' } },
            },
          }),
        },
      },
    },
  },
  components: {
    schemas: {
      LatLng: {
        type: 'object',
        required: ['latitude', 'longitude'],
        properties: {
          latitude: { type: 'number', example: 17.4401 },
          longitude: { type: 'number', example: 78.3489 },
        },
      },
      HospitalRef: {
        type: 'object',
        required: ['id', 'name'],
        properties: { id: uuid, name: { type: 'string' } },
      },
      DailySummary: {
        type: 'object',
        required: [
          'date',
          'timezone',
          'totalBookings',
          'byStatus',
          'byPriority',
          'avgMinutesToPickup',
          'pickupSample',
        ],
        properties: {
          date: { type: 'string', format: 'date' },
          timezone: { type: 'string', const: 'Asia/Kolkata' },
          totalBookings: { type: 'integer' },
          byStatus: {
            type: 'object',
            required: [...BOOKING_STATUSES],
            properties: Object.fromEntries(BOOKING_STATUSES.map((s) => [s, { type: 'integer' }])),
          },
          byPriority: {
            type: 'array',
            items: {
              type: 'object',
              required: ['priority', 'bookings', 'avgMinutesToPickup', 'pickupSample'],
              properties: {
                priority: { type: 'string', enum: [...BOOKING_PRIORITIES] },
                bookings: { type: 'integer' },
                avgMinutesToPickup: nullable({ type: 'number' }),
                pickupSample: { type: 'integer' },
              },
            },
          },
          avgMinutesToPickup: nullable({ type: 'number' }),
          pickupSample: { type: 'integer' },
        },
      },
      Hospital: {
        type: 'object',
        required: ['id', 'name', 'area', 'location'],
        properties: {
          id: uuid,
          name: { type: 'string', example: 'CityCare Hospital' },
          area: nullable({ type: 'string', example: 'Gachibowli' }),
          location: ref('LatLng'),
        },
      },
      AmbulanceRef: {
        type: 'object',
        required: ['id', 'vehicleNumber', 'type'],
        properties: {
          id: uuid,
          vehicleNumber: { type: 'string', example: 'TS09EA1001' },
          type: { type: 'string', enum: [...AMBULANCE_TYPES] },
        },
      },
      Ambulance: {
        type: 'object',
        required: [
          'id',
          'vehicleNumber',
          'type',
          'status',
          'location',
          'locationArea',
          'baseArea',
          'currentBookingId',
          'updatedAt',
        ],
        properties: {
          id: uuid,
          vehicleNumber: { type: 'string', example: 'TS09EA1001' },
          type: { type: 'string', enum: [...AMBULANCE_TYPES] },
          status: { type: 'string', enum: [...AMBULANCE_STATUSES] },
          location: ref('LatLng'),
          locationArea: {
            type: 'string',
            example: 'Gachibowli',
            description: 'The named Hyderabad area nearest to location',
          },
          baseArea: nullable({ type: 'string', example: 'Gachibowli' }),
          currentBookingId: { ...nullable(uuid), description: 'Active booking, if busy' },
          updatedAt: isoDate,
        },
      },
      CreateBookingRequest: {
        type: 'object',
        additionalProperties: false,
        required: ['patientName', 'phone', 'pickup', 'hospitalId', 'priority'],
        properties: {
          patientName: {
            type: 'string',
            minLength: 2,
            maxLength: 100,
            description: 'Trimmed; 2–100 characters.',
          },
          phone: {
            type: 'string',
            description:
              'Indian mobile: optional +91 or 0, then 10 digits starting 6–9. ' +
              'Spaces and hyphens are ignored. Stored as +91XXXXXXXXXX.',
            example: '98765 43210',
          },
          pickup: {
            ...ref('LatLng'),
            description: 'Inside Hyderabad: latitude 17.20–17.65, longitude 78.20–78.75.',
          },
          pickupAddress: {
            ...nullable({ type: 'string', maxLength: 200 }),
            description: 'Optional address or landmark; trimmed, at most 200 characters.',
            example: 'Near DLF gate 1',
          },
          hospitalId: { ...uuid, description: 'An id from GET /hospitals.' },
          priority: { type: 'string', enum: [...BOOKING_PRIORITIES] },
          notes: nullable({ type: 'string', maxLength: 500 }),
          confirmNewIncident: {
            type: 'boolean',
            default: false,
            description:
              'Set true to create even if this phone already has an active booking within ' +
              '200 m (a genuine second patient or incident). Not stored.',
          },
        },
      },
      Booking: {
        type: 'object',
        required: [
          'id',
          'patientName',
          'phone',
          'pickup',
          'pickupAddress',
          'pickupArea',
          'priority',
          'status',
          'hospital',
          'ambulance',
          'distanceKm',
          'etaMinutes',
          'notes',
          'noAmbulanceSince',
          'createdAt',
          'updatedAt',
        ],
        properties: {
          id: uuid,
          patientName: { type: 'string' },
          phone: { type: 'string', description: 'E.164', example: '+919876543210' },
          pickup: ref('LatLng'),
          pickupAddress: {
            ...nullable({ type: 'string' }),
            description: 'Address or landmark typed by the dispatcher',
          },
          pickupArea: {
            type: 'string',
            example: 'Gachibowli',
            description: 'The named Hyderabad area nearest to pickup',
          },
          priority: { type: 'string', enum: [...BOOKING_PRIORITIES] },
          status: { type: 'string', enum: [...BOOKING_STATUSES] },
          hospital: ref('HospitalRef'),
          ambulance: nullable(ref('AmbulanceRef')),
          distanceKm: nullable({ type: 'number' }),
          etaMinutes: nullable({ type: 'integer' }),
          notes: nullable({ type: 'string' }),
          noAmbulanceSince: {
            ...nullable(isoDate),
            description:
              'First time an assign found no free ambulance; the booking is waiting and ' +
              'auto-dispatch assigns the next unit that frees up',
          },
          createdAt: isoDate,
          updatedAt: isoDate,
        },
      },
      StatusHistoryEntry: {
        type: 'object',
        required: ['fromStatus', 'toStatus', 'ambulanceId', 'reason', 'changedAt'],
        properties: {
          fromStatus: nullable({ type: 'string', enum: [...BOOKING_STATUSES] }),
          toStatus: { type: 'string', enum: [...BOOKING_STATUSES] },
          ambulanceId: nullable(uuid),
          reason: { ...nullable({ type: 'string' }), description: 'e.g. a cancellation reason' },
          changedAt: isoDate,
        },
      },
      PatientNotification: {
        type: 'object',
        required: ['event', 'at', 'to', 'text'],
        properties: {
          event: {
            type: 'string',
            enum: ['booking.waiting', 'booking.assigned', 'booking.completed'],
          },
          at: { ...isoDate, description: 'When the status change happened' },
          to: { type: 'string', example: '+919876543210' },
          text: {
            type: 'string',
            example:
              'RapidDispatch: Hi Ravi, ambulance TS09EA1001 (ALS) is on its way to you. ' +
              'ETA ~7 min. You will be taken to CityCare Hospital.',
          },
        },
      },
      BookingDetail: {
        allOf: [
          ref('Booking'),
          {
            type: 'object',
            required: ['history', 'notifications'],
            properties: {
              history: { type: 'array', items: ref('StatusHistoryEntry') },
              notifications: {
                type: 'array',
                items: ref('PatientNotification'),
                description: 'SMS sent to the patient, oldest first (rebuilt, not stored)',
              },
            },
          },
        ],
      },
      Assignment: {
        type: 'object',
        required: ['ambulance', 'distanceKm', 'etaMinutes', 'selectionReason'],
        properties: {
          ambulance: ref('AmbulanceRef'),
          distanceKm: { type: 'number', description: 'Straight-line km, 2 decimals' },
          etaMinutes: {
            type: 'integer',
            description: 'Rough estimate: km × 1.4 road factor at 25 km/h, minimum 2',
          },
          selectionReason: { type: 'string', example: 'ALS preferred for critical' },
        },
      },
      AssignResponse: {
        allOf: [
          ref('BookingDetail'),
          {
            type: 'object',
            required: ['assignment'],
            properties: { assignment: ref('Assignment') },
          },
        ],
      },
      UpdateStatusRequest: {
        type: 'object',
        additionalProperties: false,
        required: ['status'],
        properties: {
          status: {
            type: 'string',
            enum: [...BOOKING_STATUSES],
            description: 'The explicit target status (not "next"), so a double click cannot skip.',
          },
          reason: {
            type: 'string',
            maxLength: 500,
            description: 'Only with status "cancelled".',
          },
        },
      },
      Pagination: {
        type: 'object',
        required: ['page', 'pageSize', 'total', 'totalPages'],
        properties: {
          page: { type: 'integer' },
          pageSize: { type: 'integer' },
          total: { type: 'integer' },
          totalPages: { type: 'integer' },
        },
      },
      BookingPage: {
        type: 'object',
        required: ['data', 'pagination'],
        properties: {
          data: { type: 'array', items: ref('Booking') },
          pagination: ref('Pagination'),
        },
      },
      Health: {
        type: 'object',
        properties: { status: { type: 'string' }, db: { type: 'string' } },
      },
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', enum: [...ERROR_CODES] },
              message: { type: 'string' },
              details: {
                type: 'object',
                description: 'e.g. `fields` (per-field messages) or `allowedNext`',
              },
            },
          },
        },
      },
    },
  },
} as const;
