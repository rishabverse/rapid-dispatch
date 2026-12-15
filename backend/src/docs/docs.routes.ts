import { Router } from 'express';
import swaggerUi, { type JsonObject } from 'swagger-ui-express';
import { openApiDocument } from './openapi.js';

/**
 * GET /openapi.json (machine-readable spec), GET /docs (Swagger UI with
 * "Try it out"), and GET / redirecting to the docs.
 */
export function docsRoutes(): Router {
  const router = Router();
  router.get('/', (_req, res) => res.redirect('/docs'));
  router.get('/openapi.json', (_req, res) => {
    res.json(openApiDocument);
  });
  router.use(
    '/docs',
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument as unknown as JsonObject, {
      customSiteTitle: 'RapidDispatch API',
      swaggerOptions: { displayRequestDuration: true, tryItOutEnabled: true },
    }),
  );
  return router;
}
