CREATE TABLE halls (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  location TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0)
) STRICT;

CREATE TABLE equipment (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE hall_equipment (
  hall_id INTEGER NOT NULL REFERENCES halls(id),
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  PRIMARY KEY (hall_id, equipment_id)
) STRICT;
