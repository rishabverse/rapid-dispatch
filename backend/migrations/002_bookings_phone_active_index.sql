-- Duplicate-booking check on create: "active bookings for this phone number".
-- Partial index: only active bookings are ever looked up by phone.
CREATE INDEX idx_bookings_phone_active
  ON bookings (phone)
  WHERE status NOT IN ('completed', 'cancelled');
