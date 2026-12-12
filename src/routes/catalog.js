const { Router } = require('express');

function createCatalogRouter(service) {
  const router = Router();

  function send(response, result) {
    if (result.ok) return response.json(result.value);
    return response.status(result.code === 'not_found' ? 404 : 400).json({ error: result.message });
  }

  router.get('/', (request, response) => send(response, service.listHalls(request.query)));
  router.get('/:id', (request, response) => send(response, service.getHall(request.params.id)));
  router.get('/:id/availability', (request, response) =>
    send(response, service.getAvailability(request.params.id, request.query.date)));
  return router;
}

module.exports = { createCatalogRouter };
