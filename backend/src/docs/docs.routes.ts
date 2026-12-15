import { Router } from 'express';
import swaggerUi, { type JsonObject } from 'swagger-ui-express';
import { openApiDocument } from './openapi.js';

/**
 * Docs live with the version they describe: GET <prefix>/openapi.json (the
 * spec) and GET <prefix>/docs (Swagger UI with "Try it out"). The old
 * unversioned /, /docs and /openapi.json redirect there.
 */
export function docsRoutes(prefix: string): Router {
  const router = Router();
  const docsPath = `${prefix}/docs`;
  const specPath = `${prefix}/openapi.json`;

  router.get('/', (_req, res) => res.redirect(301, docsPath));
  router.get('/docs', (_req, res) => res.redirect(301, docsPath));
  router.get('/openapi.json', (_req, res) => res.redirect(301, specPath));

  router.get(specPath, (_req, res) => {
    res.json(openApiDocument);
  });
  router.use(
    docsPath,
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument as unknown as JsonObject, {
      customSiteTitle: 'RapidDispatch API v1',
      swaggerOptions: { displayRequestDuration: true, tryItOutEnabled: true },
    }),
  );
  return router;
}
