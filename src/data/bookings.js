const { repositoryDatabase } = require('./repository-database');

function createBookingRepository(database) {
  const db = repositoryDatabase(database);
  const times =
    'CAST(start_at AS DOUBLE PRECISION) AS "startAt", CAST(end_at AS DOUBLE PRECISION) AS "endAt"';
  const fields = `id, hall_id AS "hallId", user_id AS "userId", ${times}, status`;
  const create = db.prepare(`
    INSERT INTO bookings (hall_id, user_id, start_at, end_at, status)
    VALUES (?, ?, ?, ?, 'confirmed') RETURNING ${fields}
  `);
  const list = db.prepare(`
    SELECT bookings.id, hall_id AS "hallId", halls.name AS "hallName", ${times}, status
    FROM bookings JOIN halls ON halls.id = bookings.hall_id
    WHERE user_id = ? ORDER BY start_at DESC, bookings.id DESC
  `);
  const find = db.prepare(`SELECT ${fields} FROM bookings WHERE id = CAST(? AS BIGINT)`);
  const cancel = db.prepare(`
    UPDATE bookings SET status = 'cancelled'
    WHERE id = ? AND user_id = ? AND status = 'confirmed' AND start_at > ?
    RETURNING ${fields}
  `);
  const hallExists = db.prepare('SELECT 1 FROM halls WHERE id = CAST(? AS BIGINT)');
  return {
    list: (userId) => list.all(userId),
    find: (id) => find.get(id),
    cancel: (id, userId, now) => cancel.get(id, userId, now),
    async create(hallId, userId, startAt, endAt) {
      try {
        return await db.transaction(async () => {
          if (!(await hallExists.get(hallId))) return { code: 'not_found' };
          return { value: await create.get(hallId, userId, startAt, endAt) };
        });
      } catch (error) {
        if (
          (error.errcode === 1811 && error.message === 'booking_overlap') ||
          (error.code === '23P01' && error.constraint === 'bookings_no_overlap')
        ) {
          return { code: 'conflict' };
        }
        throw error;
      }
    },
  };
}

module.exports = { createBookingRepository };
