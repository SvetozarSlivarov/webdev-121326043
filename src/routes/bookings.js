const { Router } = require('express');

const codes = { unauthenticated: 401, invalid: 400, not_found: 404, conflict: 409 };

function createBookingRouter(service) {
  const router = Router();
  function send(response, result, status = 200) {
    return result.ok
      ? response.status(status).json(result.value)
      : response.status(codes[result.code]).json({ error: result.message });
  }
  router.get('/', async (request, response) => send(response, await service.listMyBookings(request.userId)));
  router.post('/', async (request, response) =>
    send(response, await service.createBooking(request.userId, request.body ?? {}), 201),
  );
  router.post('/:id/cancel', async (request, response) =>
    send(response, await service.cancelBooking(request.userId, request.params.id)),
  );
  return router;
}

module.exports = { createBookingRouter };
