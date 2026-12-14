const { repositoryDatabase } = require('./repository-database');

function createCatalogRepository(database) {
  const db = repositoryDatabase(database);
  const hallColumns = 'id, name, location, capacity';
  const listHalls = db.prepare(
    `SELECT ${hallColumns} FROM halls WHERE capacity >= CAST(? AS BIGINT) ORDER BY name`,
  );
  const getHall = db.prepare(`SELECT ${hallColumns} FROM halls WHERE id = CAST(? AS BIGINT)`);
  const listEquipment = db.prepare('SELECT id, name FROM equipment ORDER BY name');
  const equipmentForHall = db.prepare(`
    SELECT equipment.id, equipment.name
    FROM hall_equipment JOIN equipment ON equipment.id = hall_equipment.equipment_id
    WHERE hall_equipment.hall_id = ? ORDER BY equipment.name
  `);
  const confirmedBookings = db.prepare(`
    SELECT CAST(start_at AS DOUBLE PRECISION) AS "startAt",
      CAST(end_at AS DOUBLE PRECISION) AS "endAt" FROM bookings
    WHERE hall_id = ? AND status = 'confirmed' AND start_at < ? AND end_at > ?
  `);

  async function withEquipment(hall) {
    return { ...hall, equipment: await equipmentForHall.all(hall.id) };
  }

  return {
    listHalls: async (minCapacity) => Promise.all((await listHalls.all(minCapacity)).map(withEquipment)),
    listEquipment: () => listEquipment.all(),
    async getHall(id) {
      const hall = await getHall.get(id);
      return hall && withEquipment(hall);
    },
    confirmedBookings: (hallId, startAt, endAt) => confirmedBookings.all(hallId, endAt, startAt),
  };
}

module.exports = { createCatalogRepository };
