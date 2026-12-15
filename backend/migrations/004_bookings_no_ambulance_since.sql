-- First time an assign attempt found no free ambulance for this booking
-- (drives the one-off "waiting" SMS and the board's "no ambulance free" note).
ALTER TABLE bookings
  ADD COLUMN no_ambulance_since timestamptz;
