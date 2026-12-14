const { isDate, timeZone } = require('./catalog');
const { ModelRequestError } = require('./model-client');

const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' });
const localClock = new Intl.DateTimeFormat('en-GB', {
  timeZone,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const fields = ['date', 'minCapacity', 'equipment', 'startMinute', 'endMinute'];
const manual = (message) => ({ mode: 'manual', message });
const providerMessages = new Map([
  ['timeout', 'Search by description timed out.'],
  ['provider_request', 'The model service rejected the request.'],
  ['provider_access', 'The model service denied access.'],
  ['provider_model', 'The configured model is unavailable.'],
  ['provider_limit', 'The model service reached its usage limit.'],
  ['provider_incomplete', 'The model service returned an incomplete response.'],
]);

function localMinute(instant) {
  const [hours, minutes] = localClock.format(new Date(instant)).split(':').map(Number);
  return hours * 60 + minutes;
}

function validCriteria(value, referenceDate, equipmentIds) {
  return (
    value &&
    typeof value === 'object' &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field)) &&
    isDate(value.date) &&
    value.date >= referenceDate &&
    Number.isSafeInteger(value.minCapacity) &&
    value.minCapacity > 0 &&
    Array.isArray(value.equipment) &&
    value.equipment.length <= equipmentIds.size &&
    value.equipment.every((name) => equipmentIds.has(name)) &&
    Number.isInteger(value.startMinute) &&
    Number.isInteger(value.endMinute) &&
    value.startMinute >= 0 &&
    value.endMinute <= 1440 &&
    value.endMinute > value.startMinute
  );
}

async function extractBeforeDeadline(client, input, timeoutMs) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new ModelRequestError('timeout', 'Model search timed out.'));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([client.extract(input, { signal: controller.signal }), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

function createModelSearch({ client, catalog, now = Date.now, timeoutMs = 12000 }) {
  return async function search({ description, consent }) {
    if (
      consent !== true ||
      typeof description !== 'string' ||
      !description.trim() ||
      description.length > 300
    ) {
      return manual(
        'Enter a description of up to 300 characters and confirm it can be sent, or use manual search.',
      );
    }
    if (!client) return manual('Search by description is unavailable. Use the manual filters below.');

    const equipmentIds = new Map((await catalog.listEquipment()).map(({ id, name }) => [name, id]));
    const referenceDate = localDate.format(now());
    let criteria;
    try {
      criteria = await extractBeforeDeadline(
        client,
        {
          description: description.trim(),
          referenceDate,
          timeZone,
          equipmentNames: [...equipmentIds.keys()],
        },
        timeoutMs,
      );
    } catch (error) {
      const message =
        (error instanceof ModelRequestError && providerMessages.get(error.code)) ||
        'Search by description could not complete.';
      return manual(`${message} Use the manual filters below.`);
    }
    if (!validCriteria(criteria, referenceDate, equipmentIds)) {
      return manual('We could not read reliable search criteria. Use the manual filters below.');
    }

    const equipment = [...new Set(criteria.equipment)].map((name) => String(equipmentIds.get(name)));
    const {
      value: { halls },
    } = await catalog.listHalls({ minCapacity: String(criteria.minCapacity), equipment });
    const matches = (
      await Promise.all(
        halls.map(async (hall) => {
          const { value } = await catalog.getAvailability(String(hall.id), criteria.date);
          if (!value) return [];
          const slots = value.slots.filter(
            (slot) =>
              localMinute(slot.startAt) >= criteria.startMinute &&
              localMinute(slot.endAt) <= criteria.endMinute,
          );
          return slots.length ? [{ hall, slots }] : [];
        }),
      )
    )
      .flat()
      .sort((a, b) => a.hall.capacity - b.hall.capacity || a.hall.id - b.hall.id);

    return {
      mode: 'results',
      criteria: { ...criteria, equipment: [...new Set(criteria.equipment)] },
      matches,
    };
  };
}

module.exports = { createModelSearch };
