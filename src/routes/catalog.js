const { Router } = require('express');

function createCatalogRouter(service, modelSearch) {
  const router = Router();

  function send(response, result) {
    if (result.ok) return response.json(result.value);
    return response.status(result.code === 'not_found' ? 404 : 400).json({ error: result.message });
  }

  router.get('/', async (request, response) => send(response, await service.listHalls(request.query)));
  router.post('/model-search', async (request, response, next) => {
    try {
      return response.json(await modelSearch(request.body ?? {}));
    } catch (error) {
      return next(error);
    }
  });
  router.get('/:id', async (request, response) => send(response, await service.getHall(request.params.id)));
  router.get('/:id/availability', async (request, response) =>
    send(response, await service.getAvailability(request.params.id, request.query.date)),
  );
  return router;
}

module.exports = { createCatalogRouter };
