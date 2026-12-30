import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestApp } from '../helpers/app.js';
import { bearer } from '../helpers/auth.js';
import { testConfig } from '../helpers/config.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
async function setup(...args: Parameters<typeof createTestApp>) {
  const context = await createTestApp(...args);
  apps.push(context.app);
  return context;
}

describe('HTTP API boundary', () => {
  it('performs the full owned CRUD lifecycle and omits internal identity fields', async () => {
    const { app } = await setup();
    const headers = bearer();
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers,
      payload: { title: '  Ship API  ' },
    });
    expect(created.statusCode).toBe(201);
    const task = created.json().data;
    expect(created.headers.location).toBe(`/api/v1/tasks/${task.id}`);
    expect(task.title).toBe('Ship API');
    expect(task).not.toHaveProperty('ownerId');
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/tasks/${task.id}`,
      headers,
      payload: { expectedVersion: 1, status: 'DONE', description: null },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data).toMatchObject({ status: 'DONE', version: 2, description: null });
    const stale = await app.inject({
      method: 'PATCH',
      url: `/api/v1/tasks/${task.id}`,
      headers,
      payload: { expectedVersion: 1, title: 'stale' },
    });
    expect(stale.statusCode).toBe(409);
    expect((await app.inject({ url: `/api/v1/tasks/${task.id}`, headers })).statusCode).toBe(200);
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/tasks/${task.id}`,
      headers,
    });
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe('');
  });
  it('hides A data from B across list, detail, update and delete', async () => {
    const { app } = await setup();
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: bearer('a'),
      payload: { title: 'Private' },
    });
    const url = `/api/v1/tasks/${created.json().data.id}`;
    const headers = bearer('b');
    expect((await app.inject({ url: '/api/v1/tasks', headers })).json().data).toEqual([]);
    for (const method of ['GET', 'PATCH', 'DELETE'] as const) {
      const result = await app.inject({
        method,
        url,
        headers,
        ...(method === 'PATCH' ? { payload: { expectedVersion: 1, title: 'hacked' } } : {}),
      });
      expect(result.statusCode).toBe(404);
    }
  });
  it.each([
    { title: '' },
    { title: ' ' },
    {},
    { title: 'x', ownerId: 'forged' },
    { title: 'x', role: 'admin' },
    { title: 'x'.repeat(201) },
  ])('rejects invalid or server-controlled create input %j', async (payload) => {
    const { app } = await setup();
    const result = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: bearer(),
      payload,
    });
    expect(result.statusCode).toBe(400);
    expect(result.headers['content-type']).toContain('application/problem+json');
    expect(result.json()).toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
  });
  it('rejects empty patch, mass assignment, malformed JSON, wrong media type and oversize input', async () => {
    const { app } = await setup({ config: { ...testConfig(), bodyLimitBytes: 1024 } });
    const headers = bearer();
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers,
      payload: { title: 'Example' },
    });
    for (const payload of [{}, { expectedVersion: 1 }, { expectedVersion: 1, ownerId: 'forged' }]) {
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/v1/tasks/${created.json().data.id}`,
            headers,
            payload,
          })
        ).statusCode,
      ).toBe(400);
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/tasks',
          headers: { ...headers, 'content-type': 'application/json' },
          payload: '{',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/tasks',
          headers: { ...headers, 'content-type': 'text/plain' },
          payload: 'text',
        })
      ).statusCode,
    ).toBe(415);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/tasks',
          headers,
          payload: { title: 'x', description: 'x'.repeat(2000) },
        })
      ).statusCode,
    ).toBe(413);
  });
  it('requires bearer auth and returns an authentication challenge', async () => {
    const { app } = await setup();
    const result = await app.inject('/api/v1/tasks');
    expect(result.statusCode).toBe(401);
    expect(result.headers['www-authenticate']).toBe('Bearer');
  });
  it('rate limits requests and keeps liveness independent of the DB', async () => {
    const { app } = await setup({
      config: { ...testConfig(), rateLimitMax: 1 },
      database: {
        probe: async () => {
          throw new Error();
        },
        close: async () => {},
      },
    });
    expect((await app.inject('/api/v1/tasks')).statusCode).toBe(401);
    const limited = await app.inject('/api/v1/tasks');
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    expect((await app.inject('/health/live')).statusCode).toBe(200);
    expect((await app.inject('/health/ready')).statusCode).toBe(503);
  });
  it('uses generated request IDs and exact CORS origin matching', async () => {
    const { app } = await setup();
    const result = await app.inject({
      url: '/health/live',
      headers: { 'x-request-id': 'untrusted', origin: 'http://localhost:5173' },
    });
    expect(result.headers['x-request-id']).not.toBe('untrusted');
    expect(result.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const blocked = await app.inject({
      url: '/health/live',
      headers: { origin: 'https://attacker.test' },
    });
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});
