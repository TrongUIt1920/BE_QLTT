import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Config } from '../../config/env.js';
import { AppError } from '../../shared/errors.js';

export function matchesSecret(actual: string | undefined, expected: string): boolean {
  const candidate = Buffer.from(actual ?? '');
  const target = Buffer.from(expected);
  return (
    target.length > 0 && candidate.length === target.length && timingSafeEqual(candidate, target)
  );
}

export function registerSecurity(app: FastifyInstance, config: Config) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  app.addHook('onRequest', async (request, reply) => {
    // Health checks do not consume a public caller's API quota.
    if (request.routeOptions.url?.startsWith('/health/')) return;
    const now = Date.now();
    let bucket = buckets.get(request.ip);
    if (bucket && bucket.resetAt <= now) {
      buckets.delete(request.ip);
      bucket = undefined;
    }
    if (!bucket) {
      // Bound memory even when an attacker rotates source IPs.
      if (buckets.size >= 10000) {
        for (const [key, value] of buckets) if (value.resetAt <= now) buckets.delete(key);
      }
      if (buckets.size >= 10000) {
        reply.header('retry-after', Math.ceil(config.rateLimitWindowMs / 1000));
        throw Object.assign(new Error('Rate limit capacity reached'), { statusCode: 429 });
      }
      bucket = { count: 0, resetAt: now + config.rateLimitWindowMs };
      buckets.set(request.ip, bucket);
    }
    bucket.count++;
    if (bucket.count > config.rateLimitMax) {
      reply.header('retry-after', Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)));
      throw Object.assign(new Error('Rate limit exceeded'), { statusCode: 429 });
    }
  });
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
    reply.header('cache-control', 'no-store');
    if (config.environment === 'production')
      reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    return payload;
  });
  app.addHook('onClose', async () => {
    buckets.clear();
  });
}

export function assertMetricsAccess(header: string | undefined, config: Config) {
  if (!matchesSecret(header, `Bearer ${config.metricsToken}`))
    throw new AppError('UNAUTHORIZED', 'Metrics credential required.');
}
