import type { FastifyInstance } from 'fastify';
import type { Static, TSchema } from '@sinclair/typebox';
import { errorResponses } from '../../platform/http/problem.js';
import { AppError } from '../../shared/errors.js';
import { authenticate } from './auth.js';
import { type Db, libraryError } from './common.js';
import type { Staff } from './schema.js';

type Access = 'public' | 'staff' | 'admin';
declare module 'fastify' {
  interface FastifyRequest {
    librarySession?: { staff: Staff; jti: string; exp: number };
  }
}
type Args<P extends TSchema, Q extends TSchema, B extends TSchema> = {
  db: Db;
  params: Static<P>;
  query: Static<Q>;
  body: Static<B>;
  session: () => { staff: Staff; jti: string; exp: number };
};
export function router(app: FastifyInstance, getDb: () => Db) {
  app.decorateRequest('librarySession');
  return function endpoint<
    R extends TSchema,
    P extends TSchema = TSchema,
    Q extends TSchema = TSchema,
    B extends TSchema = TSchema,
  >(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    access: Access,
    tag: string,
    operationId: string,
    summary: string,
    spec: {
      params?: P;
      query?: Q;
      body?: B;
      result: R;
      status?: 201 | 204;
      csv?: string;
      description?: string;
      bodyLimit?: number;
    },
    handle: (ctx: Args<P, Q, B>) => Promise<Static<R>>,
  ) {
    const status = spec.status ?? 200;
    const success = spec.csv
      ? { description: 'CSV UTF-8 (BOM)', content: { 'text/csv': { schema: spec.result } } }
      : spec.result;
    app.route({
      method,
      url,
      ...(spec.bodyLimit ? { bodyLimit: spec.bodyLimit } : {}),
      schema: {
        operationId,
        summary,
        tags: [tag],
        'x-roles': access === 'public' ? [] : access === 'staff' ? ['STAFF', 'ADMIN'] : ['ADMIN'],
        security: access === 'public' ? [] : [{ libraryToken: [] }],
        description: [
          { public: 'Công khai.', staff: 'STAFF hoặc ADMIN.', admin: 'Chỉ ADMIN.' }[access],
          spec.description,
        ]
          .filter(Boolean)
          .join(' '),
        ...(spec.params ? { params: spec.params } : {}),
        ...(spec.query ? { querystring: spec.query } : {}),
        ...(spec.body ? { body: spec.body } : {}),
        response: { ...errorResponses, [status]: success },
      },
      async onRequest(request) {
        if (access === 'public') return;
        const session = await authenticate(getDb(), request.headers.authorization);
        if (access === 'admin' && session.staff.role !== 'ADMIN')
          throw new AppError('FORBIDDEN', 'Chỉ quản trị viên được thực hiện thao tác này.');
        request.librarySession = session;
      },
      async handler(request, reply) {
        try {
          const result = await handle({
            db: getDb(),
            params: request.params as Static<P>,
            query: request.query as Static<Q>,
            body: request.body as Static<B>,
            session: () => {
              if (!request.librarySession)
                throw new AppError('UNAUTHORIZED', 'Vui lòng đăng nhập.');
              return request.librarySession;
            },
          });
          if (spec.csv)
            reply
              .type('text/csv; charset=utf-8')
              .header('content-disposition', `attachment; filename="${spec.csv}.csv"`);
          if (status === 204) return reply.code(204).send();
          return reply.code(status).send(result);
        } catch (error) {
          return libraryError(error);
        }
      },
    });
  };
}
export type Route = ReturnType<typeof router>;
