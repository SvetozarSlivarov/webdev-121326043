INSERT INTO halls (id, name, location, capacity) VALUES
  (11, 'Atlas Auditorium', 'Building C, ground floor', 72),
  (12, 'Cedar Study Room', 'Library, floor 2', 8),
  (13, 'Delta Seminar Hall', 'Building B, floor 2', 28),
  (14, 'Meridian Conference Room', 'Building C, floor 1', 48),
  (15, 'Nova Classroom', 'Building A, floor 3', 18),
  (16, 'Studio Workshop', 'Building D, ground floor', 12),
  (17, 'Summit Meeting Room', 'Building D, floor 1', 20);

INSERT INTO hall_equipment (hall_id, equipment_id) VALUES
  (11, 2), (11, 3), (12, 2), (13, 1), (13, 3), (14, 3),
  (15, 1), (15, 2), (16, 2), (17, 2), (17, 3);
