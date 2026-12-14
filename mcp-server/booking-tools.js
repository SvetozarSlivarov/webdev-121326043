const integer = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const timestamp = { type: 'string', description: 'ISO timestamp with its UTC offset.' };
const interval = { startAt: timestamp, endAt: timestamp };

function tool(name, description, properties, required) {
  return {
    name,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
  };
}

const bookingTools = [
  tool(
    'list_available_halls',
    'Find halls that are free for the full requested interval, with optional capacity and equipment filters.',
    { ...interval, minCapacity: integer, equipment: { type: 'array', items: integer } },
    ['startAt', 'endAt'],
  ),
  tool(
    'create_booking',
    'Reserve a hall for the signed-in user for the specified start and end times.',
    { ...interval, hallId: integer },
    ['hallId', 'startAt', 'endAt'],
  ),
  tool('list_my_bookings', 'List only the signed-in user’s confirmed and cancelled bookings.', {}, []),
];

const failure = (code, message) => ({ ok: false, code, message });

function validArguments(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  if (!schema.required.every((name) => Object.hasOwn(args, name))) return false;
  return Object.entries(args).every(([name, value]) => {
    if (!Object.hasOwn(schema.properties, name)) return false;
    const type = schema.properties[name].type;
    if (type === 'string') return typeof value === 'string';
    const positive = (number) => Number.isSafeInteger(number) && number > 0;
    return type === 'integer' ? positive(value) : Array.isArray(value) && value.every(positive);
  });
}

async function runBookingTool(tool, args, services, sessionToken) {
  const userId = await services?.accounts.getUserId(sessionToken);
  if (!userId) return failure('unauthenticated', 'Sign in with a valid Hall Booking session.');
  if (!validArguments(tool.inputSchema, args)) return failure('invalid', 'Invalid tool arguments.');
  if (tool.name === 'list_available_halls') {
    const { startAt, endAt, minCapacity, equipment } = args;
    return services.catalog.listHalls({
      startAt,
      endAt,
      minCapacity: minCapacity === undefined ? undefined : String(minCapacity),
      equipment: equipment?.map(String),
    });
  }
  if (tool.name === 'create_booking') return services.bookings.createBooking(userId, args);
  return services.bookings.listMyBookings(userId);
}

module.exports = { bookingTools, runBookingTool };
