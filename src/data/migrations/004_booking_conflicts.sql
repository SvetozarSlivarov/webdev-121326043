CREATE TRIGGER bookings_no_overlap_insert
BEFORE INSERT ON bookings
WHEN NEW.status = 'confirmed' AND EXISTS (
  SELECT 1 FROM bookings
  WHERE hall_id = NEW.hall_id AND status = 'confirmed'
    AND start_at < NEW.end_at AND NEW.start_at < end_at
)
BEGIN
  SELECT RAISE(ABORT, 'booking_overlap');
END;

CREATE TRIGGER bookings_no_overlap_update
BEFORE UPDATE OF hall_id, start_at, end_at, status ON bookings
WHEN NEW.status = 'confirmed' AND EXISTS (
  SELECT 1 FROM bookings
  WHERE id <> OLD.id AND hall_id = NEW.hall_id AND status = 'confirmed'
    AND start_at < NEW.end_at AND NEW.start_at < end_at
)
BEGIN
  SELECT RAISE(ABORT, 'booking_overlap');
END;
