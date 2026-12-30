import { Ajv } from 'ajv';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import type { OpenAPIV3 } from 'openapi-types';
import { createTestApp } from '../helpers/app.js';
import { bearer } from '../helpers/auth.js';

describe('generated OpenAPI contract', () => {
  it('documents every business operation, its security and problem media type', async () => {
    const { app } = await createTestApp();
    try {
      const spec = app.swagger() as OpenAPIV3.Document;
      expect(spec.openapi).toBe('3.0.3');
      const ids = new Set<string>();
      for (const [path, methods] of Object.entries(spec.paths ?? {})) {
        for (const method of ['get', 'post', 'patch', 'delete'] as const) {
          const operation = methods?.[method];
          if (!operation) continue;
          expect(operation.operationId).toBeDefined();
          expect(ids.has(operation.operationId!)).toBe(false);
          ids.add(operation.operationId!);
          if (path.startsWith('/api/')) {
            const publicRoute = path.startsWith('/api/v1/catalog') || path === '/api/v1/auth/login';
            const sample = path.startsWith('/api/v1/tasks') || path === '/api/v1/users/me';
            expect(operation.security ?? []).toEqual(
              publicRoute ? [] : sample ? [{ bearerAuth: [] }] : [{ libraryToken: [] }],
            );
            const problem = operation.responses['401'];
            expect(
              problem && 'content' in problem
                ? problem.content?.['application/problem+json']
                : undefined,
            ).toBeDefined();
          }
        }
      }
      expect([...ids]).toEqual(
        expect.arrayContaining([
          'login',
          'session',
          'logout',
          'catalog',
          'createBook',
          'updateCopy',
          'deleteGenre',
          'createTask',
        ]),
      );
    } finally {
      await app.close();
    }
  });
  it('validates actual success/error payloads against the exported schemas', async () => {
    const { app } = await createTestApp();
    try {
      const spec = app.swagger();
      const ajv = new Ajv({ strict: false });
      addFormats.default(ajv);
      ajv.addSchema(spec, 'api');
      const operations = [
        {
          method: 'POST' as const,
          path: '/api/v1/tasks',
          status: 201,
          headers: bearer(),
          payload: { title: 'Contract task' },
        },
        { method: 'GET' as const, path: '/api/v1/tasks', status: 200, headers: bearer() },
        { method: 'GET' as const, path: '/api/v1/users/me', status: 200, headers: bearer() },
        { method: 'GET' as const, path: '/api/v1/tasks', status: 401, headers: {} },
      ];
      for (const entry of operations) {
        const result = await app.inject({
          method: entry.method,
          url: entry.path,
          headers: entry.headers,
          ...('payload' in entry ? { payload: entry.payload } : {}),
        });
        expect(result.statusCode).toBe(entry.status);
        const mediaType = entry.status >= 400 ? 'application/problem+json' : 'application/json';
        const pointer = `api#/paths/${entry.path.replaceAll('~', '~0').replaceAll('/', '~1')}/${entry.method.toLowerCase()}/responses/${entry.status}/content/${mediaType.replaceAll('/', '~1')}/schema`;
        const validate = ajv.compile({ $ref: pointer });
        expect(validate(result.json()), JSON.stringify(validate.errors)).toBe(true);
      }
    } finally {
      await app.close();
    }
  });
});
