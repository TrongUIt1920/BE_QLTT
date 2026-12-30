import { Type } from '@sinclair/typebox';
import { object } from './schema.js';

export const Problem = object({
  type: Type.String(),
  title: Type.String(),
  status: Type.Integer(),
  detail: Type.String(),
  instance: Type.String(),
  code: Type.String(),
  requestId: Type.String(),
  errors: Type.Optional(Type.Array(object({ field: Type.String(), code: Type.String() }))),
});
export const errorResponses = Object.fromEntries(
  [400, 401, 403, 404, 409, 413, 415, 429, 500, 503].map((status) => [
    status,
    {
      description: 'RFC 9457 Problem Details',
      content: { 'application/problem+json': { schema: Problem } },
    },
  ]),
);
