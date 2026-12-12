function createCatalogRepository(db) {
  const hallColumns = 'id, name, location, capacity';
  const listHalls = db.prepare(`SELECT ${hallColumns} FROM halls WHERE capacity >= ? ORDER BY name`);
  const getHall = db.prepare(`SELECT ${hallColumns} FROM halls WHERE id = ?`);
  const listEquipment = db.prepare('SELECT id, name FROM equipment ORDER BY name');
  const equipmentForHall = db.prepare(`
    SELECT equipment.id, equipment.name
    FROM hall_equipment JOIN equipment ON equipment.id = hall_equipment.equipment_id
    WHERE hall_equipment.hall_id = ? ORDER BY equipment.name
  `);
  const confirmedBookings = db.prepare(`
    SELECT start_at AS startAt, end_at AS endAt FROM bookings
    WHERE hall_id = ? AND status = 'confirmed' AND start_at < ? AND end_at > ?
  `);

  function withEquipment(hall) {
    return { ...hall, equipment: equipmentForHall.all(hall.id) };
  }

  return {
    listHalls: minCapacity => listHalls.all(minCapacity).map(withEquipment),
    listEquipment: () => listEquipment.all(),
    getHall(id) {
      const hall = getHall.get(id);
      return hall && withEquipment(hall);
    },
    confirmedBookings: (hallId, startAt, endAt) => confirmedBookings.all(hallId, endAt, startAt),
  };
}

module.exports = { createCatalogRepository };
