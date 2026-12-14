INSERT INTO halls (id, name, location, capacity) VALUES
  (1, 'Orion Hall', 'Building A, floor 1', 32),
  (2, 'Vega Room', 'Building A, floor 2', 16),
  (3, 'Sirius Lab', 'Building B, floor 1', 24);

INSERT INTO equipment (id, name) VALUES
  (1, 'Projector'), (2, 'Whiteboard'), (3, 'Video conferencing');

INSERT INTO hall_equipment (hall_id, equipment_id) VALUES
  (1, 1), (1, 2), (2, 1), (2, 2), (3, 1), (3, 3);
