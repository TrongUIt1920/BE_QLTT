import type { FastifyInstance } from 'fastify';
import { AppError } from '../../shared/errors.js';

const statuses = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNAVAILABLE: 503,
} as const;
const titles: Record<number, string> = {
  400: 'Invalid request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not found',
  409: 'Conflict',
  413: 'Payload too large',
  415: 'Unsupported media type',
  429: 'Too many requests',
  500: 'Internal server error',
  503: 'Service unavailable',
};

export function registerErrorHandler(app: FastifyInstance) {
  app.setNotFoundHandler(async () => {
    throw new AppError('NOT_FOUND', 'Resource not found.');
  });
  app.setErrorHandler(
    (
      error: Error & {
        statusCode?: number;
        validation?: { instancePath: string; keyword: string; params: Record<string, unknown> }[];
      },
      request,
      reply,
    ) => {
      const application = error instanceof AppError;
      const status = application
        ? statuses[error.code]
        : error.statusCode && [400, 401, 403, 404, 413, 415, 429, 503].includes(error.statusCode)
          ? error.statusCode
          : 500;
      const code = application
        ? error.code
        : ({
            400: 'VALIDATION_ERROR',
            413: 'BODY_TOO_LARGE',
            415: 'UNSUPPORTED_MEDIA_TYPE',
            429: 'RATE_LIMITED',
            503: 'UNAVAILABLE',
          }[status] ?? 'INTERNAL_ERROR');
      if (status === 500) {
        // Raw error messages/cause may contain SQL, URLs or credentials. Keep server stack frames only.
        request.log.error(
          {
            errorName: error.name,
            stack: error.stack
              ?.split('\n')
              .filter((line) => /^\s+at\s/.test(line))
              .join('\n'),
          },
          'Unhandled request error',
        );
      }
      if (status === 401) reply.header('www-authenticate', 'Bearer');
      return reply
        .code(status)
        .type('application/problem+json')
        .send({
          type: `urn:problem:${code.toLowerCase().replaceAll('_', '-')}`,
          title: titles[status] ?? titles[500],
          status,
          detail: application ? error.message : (titles[status] ?? 'Request failed.'),
          instance: `urn:request:${request.id}`,
          code,
          requestId: request.id,
          ...(error.validation
            ? {
                errors: error.validation.map((item) => ({
                  field: item.instancePath || '/',
                  code: item.keyword.toUpperCase(),
                })),
              }
            : {}),
        });
    },
  );
}
