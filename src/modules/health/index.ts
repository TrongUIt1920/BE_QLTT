import { Type } from '@sinclair/typebox';
import type { FastifyInstance } from 'fastify';
import { object } from '../../platform/http/schema.js';
import { errorResponses } from '../../platform/http/problem.js';
import { AppError } from '../../shared/errors.js';

export interface HealthState {
  ready: boolean;
}
export function registerHealthRoutes(
  app: FastifyInstance,
  state: HealthState,
  probe: () => Promise<void>,
  timeoutMs: number,
) {
  const response = { 200: object({ status: Type.Literal('ok') }), 503: errorResponses[503] };
  let pendingProbe: Promise<void> | undefined;
  app.get(
    '/health/live',
    { schema: { tags: ['Health'], operationId: 'liveness', security: [], response } },
    async () => ({ status: 'ok' }),
  );
  app.get(
    '/health/ready',
    { schema: { tags: ['Health'], operationId: 'readiness', security: [], response } },
    async () => {
      if (!state.ready) throw new AppError('UNAVAILABLE', 'Service is not ready.');
      // Share the underlying check if it outlives the HTTP deadline; do not stack probes.
      pendingProbe ??= probe().finally(() => {
        pendingProbe = undefined;
      });
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          pendingProbe,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('Health deadline')), timeoutMs);
          }),
        ]);
        if (!state.ready) throw new Error();
        return { status: 'ok' };
      } catch {
        throw new AppError('UNAVAILABLE', 'Service is not ready.');
      } finally {
        clearTimeout(timer);
      }
    },
  );
}
