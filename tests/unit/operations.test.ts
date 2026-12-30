import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTaskService } from '../../src/modules/tasks/index.js';
import { createShutdown } from '../../src/platform/shutdown.js';
import { createMemoryStore } from '../helpers/memory-store.js';
import { createTestApp } from '../helpers/app.js';
import { bearer } from '../helpers/auth.js';
import { testConfig } from '../helpers/config.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
describe('operational contracts', () => {
  it('returns a safe 500 and never logs credentials, query values, SQL or raw error messages', async () => {
    const store = createMemoryStore();
    store.tasks.listOwned = async () => {
      throw new Error(
        'Database failed\nSELECT password FROM users; sqlserver://db;database=app;user=app;password=secret',
      );
    };
    let log = '';
    const stream = new Writable({
      write(chunk, _encoding, done) {
        log += String(chunk);
        done();
      },
    });
    const { app } = await createTestApp({
      tasks: createTaskService(store.tasks, store.unitOfWork),
      logger: { level: 'info', stream },
    });
    apps.push(app);
    const headers = { ...bearer(), cookie: 'private-cookie', 'x-secret': 'private-header' };
    const result = await app.inject({ url: '/api/v1/tasks', headers });
    expect(result.statusCode).toBe(500);
    expect(result.json()).toMatchObject({ code: 'INTERNAL_ERROR', status: 500 });
    await app.inject('/unmatched?token=private-query');
    for (const secret of [
      headers.authorization,
      'private-cookie',
      'private-header',
      'private-query',
      'sqlserver://',
      'SELECT password',
    ]) {
      expect(log).not.toContain(secret);
      expect(result.body).not.toContain(secret);
    }
    expect(log).toContain(result.json().requestId);
  });
  it('protects metrics and labels observations using templates', async () => {
    const token = 'metrics-test-token-value';
    const { app } = await createTestApp({
      config: { ...testConfig(), metricsEnabled: true, metricsToken: token },
    });
    apps.push(app);
    const id = '00000000-0000-0000-0000-000000000001';
    await app.inject({ url: `/api/v1/tasks/${id}`, headers: bearer() });
    expect((await app.inject('/metrics')).statusCode).toBe(401);
    const metrics = await app.inject({
      url: '/metrics',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(metrics.statusCode).toBe(200);
    expect(metrics.body).toContain('route="/api/v1/tasks/:id"');
    expect(metrics.body).not.toContain(id);
    expect(metrics.body).toContain('http_request_duration_seconds_bucket');
  });
  it('bounds readiness wait and shares a stalled dependency probe', async () => {
    let count = 0;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { app } = await createTestApp({
      config: { ...testConfig(), healthTimeoutMs: 10 },
      database: {
        probe: () => {
          count++;
          return pending;
        },
        close: async () => {
          finish();
        },
      },
    });
    apps.push(app);
    const results = await Promise.all([app.inject('/health/ready'), app.inject('/health/ready')]);
    expect(results.map((result) => result.statusCode)).toEqual([503, 503]);
    expect(count).toBe(1);
    finish();
  });
  it('marks readiness false and closes resources once for repeated shutdown', async () => {
    let closed = 0;
    const health = { ready: true };
    const { app } = await createTestApp({
      health,
      database: {
        probe: async () => {},
        close: async () => {
          closed++;
        },
      },
    });
    apps.push(app);
    const stop = createShutdown(app, health, 1000, () => {
      throw new Error('Unexpected deadline');
    });
    const first = stop('SIGTERM');
    expect(health.ready).toBe(false);
    expect(stop('SIGINT')).toBe(first);
    await first;
    expect(closed).toBe(1);
  });
});
