const timeZone = 'Europe/Sofia';
const hour = 60 * 60 * 1000;
const sofiaTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function positiveInteger(value) {
  return (
    typeof value === 'string' &&
    /^\d+$/.test(value) &&
    Number.isSafeInteger(Number(value)) &&
    Number(value) > 0
  );
}

function parseInstant(value) {
  if (typeof value !== 'string' || !isDate(value.slice(0, 10))) return NaN;
  const format =
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:[0-5]\d)$/;
  return format.test(value) ? Date.parse(value) : NaN;
}

function dailySlots(date, now) {
  const midnightUtc = Date.parse(date);
  const slots = [];
  for (let startAt = midnightUtc - 4 * hour; startAt < midnightUtc + 24 * hour; startAt += hour) {
    if (startAt <= now) continue;
    const [day, localTime] = sofiaTime.format(startAt).split(' ');
    if (day === date && localTime >= '08:00' && localTime < '20:00') {
      slots.push({ startAt, endAt: startAt + hour });
    }
  }
  return slots;
}

async function availableSlots(repository, hallId, slots) {
  if (!slots.length) return [];
  const bookings = await repository.confirmedBookings(hallId, slots[0].startAt, slots.at(-1).endAt);
  return slots.filter(
    (slot) => !bookings.some((booking) => booking.startAt < slot.endAt && slot.startAt < booking.endAt),
  );
}

const success = (value) => ({ ok: true, value });
const invalid = (message) => ({ ok: false, code: 'invalid', message });
const notFound = { ok: false, code: 'not_found', message: 'Hall not found.' };

function createCatalogService(repository, now = Date.now) {
  return {
    listEquipment: () => repository.listEquipment(),
    async listHalls({ minCapacity, equipment, date, startAt, endAt }) {
      if (minCapacity !== undefined && !positiveInteger(minCapacity)) {
        return invalid('Minimum capacity must be a positive whole number.');
      }
      const equipmentIds = equipment === undefined ? [] : [].concat(equipment);
      if (!equipmentIds.every(positiveInteger)) {
        return invalid('Equipment IDs must be positive whole numbers.');
      }
      const currentTime = now();
      let slots;
      if (date !== undefined) {
        if (!isDate(date)) return invalid('Use a valid YYYY-MM-DD date.');
        if (startAt !== undefined || endAt !== undefined) {
          return invalid('Use either a date or an explicit time interval.');
        }
        slots = dailySlots(date, currentTime);
      } else if (startAt !== undefined || endAt !== undefined) {
        const start = parseInstant(startAt);
        const end = parseInstant(endAt);
        if (!(start > currentTime && end > start)) {
          return invalid('Use a future interval with an explicit UTC offset and an end after its start.');
        }
        slots = [{ startAt: start, endAt: end }];
      }

      const halls = (await repository.listHalls(Number(minCapacity ?? 1))).filter((hall) =>
        equipmentIds.every((id) => hall.equipment.some((item) => item.id === Number(id))),
      );
      const available =
        slots === undefined
          ? halls
          : (
              await Promise.all(
                halls.map(async (hall) =>
                  (await availableSlots(repository, hall.id, slots)).length ? hall : null,
                ),
              )
            ).filter(Boolean);
      return success({ halls: available, equipment: await repository.listEquipment() });
    },

    async getHall(id) {
      if (!positiveInteger(id)) return invalid('Hall ID must be a positive whole number.');
      const hall = await repository.getHall(Number(id));
      return hall ? success(hall) : notFound;
    },

    async getAvailability(id, date) {
      if (!isDate(date)) return invalid('Use a valid YYYY-MM-DD date.');
      const result = await this.getHall(id);
      if (!result.ok) return result;
      const slots = await availableSlots(repository, result.value.id, dailySlots(date, now()));
      return success({
        date,
        timeZone,
        slots: slots.map(({ startAt, endAt }) => ({
          startAt: new Date(startAt).toISOString(),
          endAt: new Date(endAt).toISOString(),
        })),
      });
    },
  };
}

module.exports = { createCatalogService, positiveInteger, parseInstant, isDate, timeZone };
