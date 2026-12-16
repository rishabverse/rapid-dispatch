import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { openApiDocument } from '../../src/openapi/openapi.js';
import { SEED_HOSPITALS } from '../../src/db/seedData.js';
import { CreateBookingBody } from '../../src/modules/bookings/bookings.schemas.js';

/** Routes that serve the docs themselves; not part of the documented API. */
const DOCS_ROUTES = new Set([
  'GET /',
  'GET /docs',
  'GET /openapi.json',
  'GET /api/v1/openapi.json',
]);
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { stack?: Layer[] };
}

/** "METHOD /path" for every route Express registered, with :id written as {id}. */
function registeredRoutes(): string[] {
  // The pool never connects: listing routes needs no database.
  const app = createApp({ pool: new pg.Pool(), webOrigins: [], logRequests: false });
  const routes: string[] = [];
  const walk = (stack: Layer[]) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) {
          routes.push(`${method.toUpperCase()} ${layer.route.path.replace(/:(\w+)/g, '{$1}')}`);
        }
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack);
      }
    }
  };
  walk((app as unknown as { router: { stack: Layer[] } }).router.stack);
  return routes.filter((r) => !DOCS_ROUTES.has(r)).sort();
}

function documentedRoutes(): string[] {
  return Object.entries(openApiDocument.paths)
    .flatMap(([path, ops]) =>
      Object.keys(ops)
        .filter((m) => HTTP_METHODS.has(m))
        .map((m) => `${m.toUpperCase()} ${path}`),
    )
    .sort();
}

describe('OpenAPI document', () => {
  it('documents exactly the routes the app serves', () => {
    expect(documentedRoutes()).toEqual(registeredRoutes());
  });

  it('has a create-booking example that the real validation accepts', () => {
    const example =
      openApiDocument.paths['/bookings'].post.requestBody.content['application/json'].example;
    expect(CreateBookingBody.safeParse(example).success).toBe(true);
  });

  it('uses a seeded hospital in the example, so "Try it out" works on a fresh database', () => {
    const example =
      openApiDocument.paths['/bookings'].post.requestBody.content['application/json'].example;
    expect(SEED_HOSPITALS.map((h) => h.id)).toContain(
      (example as { hospitalId: string }).hospitalId,
    );
  });

  it('only references schemas that exist', () => {
    const refs = JSON.stringify(openApiDocument).match(/#\/components\/schemas\/\w+/g) ?? [];
    const defined = Object.keys(openApiDocument.components.schemas);
    for (const ref of new Set(refs)) {
      expect(defined).toContain(ref.split('/').pop());
    }
  });
});
