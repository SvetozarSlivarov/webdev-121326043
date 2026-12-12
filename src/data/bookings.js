const { immediate } = require('./transaction');

function createBookingRepository(db) {
  const fields = `id, hall_id AS hallId, user_id AS userId, start_at AS startAt,
    end_at AS endAt, status`;
  const create = db.prepare(`
    INSERT INTO bookings (hall_id, user_id, start_at, end_at, status)
    VALUES (?, ?, ?, ?, 'confirmed') RETURNING ${fields}
  `);
  const list = db.prepare(`
    SELECT bookings.id, hall_id AS hallId, halls.name AS hallName,
      start_at AS startAt, end_at AS endAt, status
    FROM bookings JOIN halls ON halls.id = bookings.hall_id
    WHERE user_id = ? ORDER BY start_at DESC, bookings.id DESC
  `);
  const find = db.prepare(`SELECT ${fields} FROM bookings WHERE id = ?`);
  const cancel = db.prepare(`
    UPDATE bookings SET status = 'cancelled'
    WHERE id = ? AND user_id = ? AND status = 'confirmed' AND start_at > ?
    RETURNING ${fields}
  `);
  const hallExists = db.prepare('SELECT 1 FROM halls WHERE id = ?');
  return {
    list: userId => list.all(userId),
    find: id => find.get(id),
    cancel: (id, userId, now) => cancel.get(id, userId, now),
    create(hallId, userId, startAt, endAt) {
      try {
        return immediate(db, () => {
          if (!hallExists.get(hallId)) return { code: 'not_found' };
          return { value: create.get(hallId, userId, startAt, endAt) };
        });
      } catch (error) {
        if (error.errcode === 1811 && error.message === 'booking_overlap') return { code: 'conflict' };
        throw error;
      }
    },
  };
}

module.exports = { createBookingRepository };
