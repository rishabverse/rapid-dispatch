-- RapidDispatch initial schema (scoping doc section 4).
-- Enum values must match packages/shared/src/enums.ts.

CREATE TYPE ambulance_type   AS ENUM ('BLS', 'ALS');
CREATE TYPE ambulance_status AS ENUM ('available', 'busy');
CREATE TYPE booking_priority AS ENUM ('critical', 'urgent', 'normal');
CREATE TYPE booking_status   AS ENUM (
  'requested', 'assigned', 'en_route', 'at_pickup', 'to_hospital', 'completed', 'cancelled'
);

-- 4.2 ambulances ------------------------------------------------------------
CREATE TABLE ambulances (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_number text NOT NULL UNIQUE,
  type           ambulance_type NOT NULL,
  latitude       double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude      double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  status         ambulance_status NOT NULL DEFAULT 'available',
  base_area      text,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Candidate query on assign: available ambulances of a given type.
CREATE INDEX idx_ambulances_status_type ON ambulances (status, type);

-- 4.3 hospitals -------------------------------------------------------------
CREATE TABLE hospitals (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name      text NOT NULL UNIQUE,
  area      text,
  latitude  double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180)
);

-- 4.4 bookings --------------------------------------------------------------
CREATE TABLE bookings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_name     text NOT NULL CHECK (char_length(btrim(patient_name)) BETWEEN 2 AND 100),
  phone            text NOT NULL CHECK (phone ~ '^\+91[0-9]{10}$'),
  pickup_latitude  double precision NOT NULL CHECK (pickup_latitude BETWEEN -90 AND 90),
  pickup_longitude double precision NOT NULL CHECK (pickup_longitude BETWEEN -180 AND 180),
  hospital_id      uuid NOT NULL REFERENCES hospitals (id),
  priority         booking_priority NOT NULL,
  status           booking_status NOT NULL DEFAULT 'requested',
  ambulance_id     uuid REFERENCES ambulances (id), -- kept after completion for history
  distance_km      numeric(6, 2) CHECK (distance_km >= 0),
  eta_minutes      integer CHECK (eta_minutes >= 0),
  notes            text CHECK (char_length(notes) <= 500),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  -- Once assigned (and through completion) a booking always has an ambulance.
  CONSTRAINT ck_bookings_ambulance_when_assigned
    CHECK (status IN ('requested', 'cancelled') OR ambulance_id IS NOT NULL)
);

-- Board query: active bookings ordered by priority, then age.
CREATE INDEX idx_bookings_status_priority_created ON bookings (status, priority, created_at);
CREATE INDEX idx_bookings_ambulance_id ON bookings (ambulance_id);

-- Safety net (D-08): the database itself refuses a second active booking for
-- the same ambulance, even if application locking has a bug. 23505 -> 409.
CREATE UNIQUE INDEX uq_one_active_booking_per_ambulance
  ON bookings (ambulance_id)
  WHERE status IN ('assigned', 'en_route', 'at_pickup', 'to_hospital');

-- 4.5 booking_status_history --------------------------------------------------
-- One row per status change (including creation), written in the same
-- transaction as the change: the "timestamps for each status change".
CREATE TABLE booking_status_history (
  id           bigserial PRIMARY KEY,
  booking_id   uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  from_status  booking_status, -- NULL for the initial 'requested' row
  to_status    booking_status NOT NULL,
  ambulance_id uuid REFERENCES ambulances (id),
  changed_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_booking_status_history_booking ON booking_status_history (booking_id, changed_at);
