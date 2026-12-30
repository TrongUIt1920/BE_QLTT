import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { FastifyInstance } from 'fastify';
import type { Config } from '../../config/env.js';
import { assertMetricsAccess } from '../http/security.js';

const bounds = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
export function registerMetrics(
  app: FastifyInstance,
  config: Config,
  poolStats?: () => { total: number; idle: number; waiting: number },
) {
  if (!config.metricsEnabled) return;
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  const series = new Map<string, { count: number; sum: number; buckets: number[] }>();
  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unmatched';
    const method = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS'].includes(
      request.method,
    )
      ? request.method
      : 'OTHER';
    const labels = `method=${JSON.stringify(method)},route=${JSON.stringify(route)},status=${JSON.stringify(String(reply.statusCode))}`;
    const current = series.get(labels) ?? { count: 0, sum: 0, buckets: bounds.map(() => 0) };
    const duration = reply.elapsedTime / 1000;
    current.count++;
    current.sum += duration;
    bounds.forEach((bound, index) => {
      if (duration <= bound) current.buckets[index] = (current.buckets[index] ?? 0) + 1;
    });
    series.set(labels, current);
  });
  app.get('/metrics', { schema: { hide: true } }, async (request, reply) => {
    assertMetricsAccess(request.headers.authorization, config);
    const lines = [
      '# TYPE http_requests_total counter',
      '# TYPE http_request_duration_seconds histogram',
    ];
    for (const [labels, value] of series) {
      lines.push(`http_requests_total{${labels}} ${value.count}`);
      bounds.forEach((bound, index) =>
        lines.push(
          `http_request_duration_seconds_bucket{${labels},le="${bound}"} ${value.buckets[index]}`,
        ),
      );
      lines.push(
        `http_request_duration_seconds_bucket{${labels},le="+Inf"} ${value.count}`,
        `http_request_duration_seconds_count{${labels}} ${value.count}`,
        `http_request_duration_seconds_sum{${labels}} ${value.sum}`,
      );
    }
    lines.push(
      '# TYPE process_resident_memory_bytes gauge',
      `process_resident_memory_bytes ${process.memoryUsage().rss}`,
      '# TYPE nodejs_eventloop_lag_seconds gauge',
      `nodejs_eventloop_lag_seconds ${Number.isFinite(lag.mean) ? lag.mean / 1e9 : 0}`,
    );
    const pool = poolStats?.();
    if (pool)
      for (const [key, value] of Object.entries(pool))
        lines.push(`# TYPE db_pool_${key} gauge`, `db_pool_${key} ${value}`);
    return reply.type('text/plain; version=0.0.4; charset=utf-8').send(lines.join('\n') + '\n');
  });
  app.addHook('onClose', async () => {
    lag.disable();
    series.clear();
  });
}
