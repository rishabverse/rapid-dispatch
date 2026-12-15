-- Optional free-text reason on a status change (used when cancelling).
ALTER TABLE booking_status_history
  ADD COLUMN reason text CHECK (char_length(reason) <= 500);
