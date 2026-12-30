import { openApiDocument } from './platform/http/openapi.js';
import type { OpenAPIV3 } from 'openapi-types';
import { registerLibrary } from './modules/library/index.js';
import type { PrismaClient } from './generated/prisma/client.js';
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
  examples?: { auth: Authenticator; users: UserService; tasks: TaskService };
  database: {
    client?: PrismaClient;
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
      exposedHeaders: ['location', 'content-disposition', 'x-request-id', 'retry-after'],
      maxAge: 600,
    });
    // Must be registered before routes, including when the development UI is disabled.
    // https://github.com/fastify/fastify-swagger#usage
    await app.register(swagger, {
      transformObject: (input) =>
        'openapiObject' in input
          ? openApiDocument(input.openapiObject as OpenAPIV3.Document)
          : input.swaggerObject,
      openapi: {
        openapi: '3.0.3',
        info: {
          title: 'IE103 · Quản lý thư viện',
          version: '1.0.0',
          description: 'Thư viện dùng libraryToken từ /api/v1/auth/login.',
        },
        components: {
          securitySchemes: {
            ...(deps.examples ? { bearerAuth: { type: 'http' as const, scheme: 'bearer' } } : {}),
            libraryToken: {
              type: 'http',
              scheme: 'bearer',
              description: 'accessToken từ POST /api/v1/auth/login',
            },
          },
        },
      },
    });
    registerHealthRoutes(app, health, () => deps.database.probe(), config.healthTimeoutMs);
    registerMetrics(app, config, deps.database.poolStats);
    if (config.docsEnabled)
      app.get('/documentation/json', { schema: { hide: true } }, async () => app.swagger());
    await app.register(async (api) => registerLibrary(api, deps.database.client, config), {
      prefix: '/api/v1',
    });
    const examples = deps.examples;
    if (config.environment === 'test' && examples)
      await app.register(
        async (api) => {
          api.addHook('onRequest', async (request) => {
            const identity = await examples.auth.authenticate(request.headers.authorization);
            const user = await examples.users.resolveIdentity(identity);
            request.principal = { userId: user.id };
          });
          registerUserRoutes(api, examples.users);
          registerTaskRoutes(api, examples.tasks);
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
