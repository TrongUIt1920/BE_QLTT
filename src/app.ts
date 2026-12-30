import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import type { Config } from './config/env.js';
import type { Principal } from './shared/principal.js';
import { registerTaskRoutes, type TaskService } from './modules/tasks/index.js';
import { registerUserRoutes, type UserService } from './modules/users/index.js';
import { registerHealthRoutes, type HealthState } from './modules/health/index.js';
import { registerErrorHandler } from './platform/http/error-handler.js';
import { registerSecurity } from './platform/http/security.js';
import type { Authenticator } from './platform/http/auth.js';
import { registerMetrics } from './platform/observability/metrics.js';
import { registerValidation } from './platform/http/validation.js';

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal;
  }
}
export interface AppDependencies {
  config: Config;
  auth: Authenticator;
  users: UserService;
  tasks: TaskService;
  database: {
    probe(): Promise<void>;
    close(): Promise<void>;
    poolStats?: () => { total: number; idle: number; waiting: number };
  };
  health?: HealthState;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp(deps: AppDependencies) {
  const { config } = deps;
  const health = deps.health ?? { ready: true };
  const app = Fastify({
    logger: deps.logger ?? {
      level: config.logLevel,
      base: { service: config.serviceName, environment: config.environment },
      timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'res.headers["set-cookie"]',
          'password',
          'refreshToken',
          'secret',
        ],
        censor: '[REDACTED]',
      },
    },
    disableRequestLogging: true,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    trustProxy: config.trustProxy,
    bodyLimit: config.bodyLimitBytes,
    requestTimeout: 10000,
    connectionTimeout: 15000,
    keepAliveTimeout: 5000,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: 'array', allErrors: false } },
  });
  app.decorateRequest('principal');
  registerValidation(app);
  registerErrorHandler(app);
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });
  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
      {
        requestId: request.id,
        method: request.method,
        route: request.routeOptions.url ?? 'unmatched',
        statusCode: reply.statusCode,
        duration: reply.elapsedTime,
      },
      'request completed',
    );
  });
  app.addHook('onClose', async () => {
    health.ready = false;
    await deps.database.close();
  });
  registerSecurity(app, config);
  try {
    await app.register(cors, {
      origin: config.corsOrigins,
      credentials: false,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      exposedHeaders: ['location', 'x-request-id', 'retry-after'],
      maxAge: 600,
    });
    // Must be registered before routes, including when the development UI is disabled.
    // https://github.com/fastify/fastify-swagger#usage
    await app.register(swagger, {
      openapi: {
        openapi: '3.0.3',
        info: {
          title: 'Backend API',
          version: '1.0.0',
          description: 'Owner-scoped Tasks reference API. PATCH requires expectedVersion.',
        },
        components: {
          securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
        },
      },
    });
    registerHealthRoutes(app, health, () => deps.database.probe(), config.healthTimeoutMs);
    registerMetrics(app, config, deps.database.poolStats);
    if (config.docsEnabled)
      app.get('/documentation/json', { schema: { hide: true } }, async () => app.swagger());
    await app.register(
      async (api) => {
        api.addHook('onRequest', async (request) => {
          const identity = await deps.auth.authenticate(request.headers.authorization);
          const user = await deps.users.resolveIdentity(identity);
          request.principal = { userId: user.id };
        });
        registerUserRoutes(api, deps.users);
        registerTaskRoutes(api, deps.tasks);
      },
      { prefix: '/api/v1' },
    );
    await app.ready();
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
