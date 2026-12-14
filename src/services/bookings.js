const { positiveInteger, parseInstant } = require('./catalog');

const fail = (code, message) => ({ ok: false, code, message });
const unauthenticated = () => fail('unauthenticated', 'Sign in to manage bookings.');
const serialize = ({ startAt, endAt, ...booking }) => ({
  ...booking,
  startAt: new Date(startAt).toISOString(),
  endAt: new Date(endAt).toISOString(),
});

function createBookingService(repository, now = Date.now) {
  return {
    async createBooking(userId, { hallId, startAt, endAt }) {
      if (!userId) return unauthenticated();
      const start = parseInstant(startAt);
      const end = parseInstant(endAt);
      if (!positiveInteger(String(hallId)) || !(start > now() && end > start)) {
        return fail('invalid', 'Choose a hall and a future interval with an end after its start.');
      }
      const result = await repository.create(Number(hallId), userId, start, end);
      if (result.code === 'not_found') return fail('not_found', 'Hall not found.');
      if (result.code === 'conflict') return fail('conflict', 'This hall is already booked for that time.');
      return { ok: true, value: serialize(result.value) };
    },
    async listMyBookings(userId) {
      if (!userId) return unauthenticated();
      return { ok: true, value: (await repository.list(userId)).map(serialize) };
    },
    async cancelBooking(userId, id) {
      if (!userId) return unauthenticated();
      if (!positiveInteger(String(id))) return fail('invalid', 'Invalid booking ID.');
      const booking = await repository.find(Number(id));
      if (!booking || booking.userId !== userId) return fail('not_found', 'Booking not found.');
      const cancelled = await repository.cancel(booking.id, userId, now());
      if (!cancelled) return fail('conflict', 'Only a future confirmed booking can be cancelled.');
      return { ok: true, value: serialize(cancelled) };
    },
  };
}

module.exports = { createBookingService };
