import type { FastifyInstance } from 'fastify';
import { Type } from '@sinclair/typebox';
import {
  Id,
  Timestamp,
  envelope,
  object,
  type TypeBoxProvider,
} from '../../platform/http/schema.js';
import { errorResponses } from '../../platform/http/problem.js';
import type { UserService } from './user.service.js';

export function registerUserRoutes(instance: FastifyInstance, users: UserService) {
  instance.withTypeProvider<TypeBoxProvider>().get(
    '/users/me',
    {
      schema: {
        tags: ['Users'],
        operationId: 'getCurrentUser',
        summary: 'Read the current user profile',
        security: [{ bearerAuth: [] }],
        response: {
          ...errorResponses,
          200: envelope(
            object({
              id: Id,
              displayName: Type.Union([Type.String(), Type.Null()]),
              createdAt: Timestamp,
            }),
          ),
        },
      },
    },
    async (request) => {
      const user = await users.me(request.principal);
      return {
        data: {
          id: user.id,
          displayName: user.displayName,
          createdAt: user.createdAt.toISOString(),
        },
      };
    },
  );
}
