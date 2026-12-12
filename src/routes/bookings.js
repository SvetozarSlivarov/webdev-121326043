const { Router } = require('express');

const codes = { unauthenticated: 401, invalid: 400, not_found: 404, conflict: 409 };

function createBookingRouter(service) {
  const router = Router();
  function send(response, result, status = 200) {
    return result.ok
      ? response.status(status).json(result.value)
      : response.status(codes[result.code]).json({ error: result.message });
  }
  router.get('/', (request, response) => send(response, service.listMyBookings(request.userId)));
  router.post('/', (request, response) =>
    send(response, service.createBooking(request.userId, request.body ?? {}), 201));
  router.post('/:id/cancel', (request, response) =>
    send(response, service.cancelBooking(request.userId, request.params.id)));
  return router;
}

module.exports = { createBookingRouter };
