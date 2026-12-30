import type { FastifyInstance } from 'fastify';
import type { HealthState } from '../modules/health/index.js';

export function createShutdown(
  app: FastifyInstance,
  health: HealthState,
  graceMs: number,
  onDeadline: () => void,
) {
  let closing: Promise<void> | undefined;
  return (reason: string) => {
    if (closing) return closing;
    health.ready = false;
    app.log.info({ reason }, 'Shutting down');
    const timer = setTimeout(onDeadline, graceMs);
    timer.unref();
    closing = app.close().finally(() => clearTimeout(timer));
    return closing;
  };
}
