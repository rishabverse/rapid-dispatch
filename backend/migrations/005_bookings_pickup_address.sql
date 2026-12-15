-- Optional free-text address or landmark for the pickup ("Opp. JNTU gate 2"),
-- typed by the dispatcher next to the coordinates.
ALTER TABLE bookings
  ADD COLUMN pickup_address text CHECK (char_length(pickup_address) <= 200);
