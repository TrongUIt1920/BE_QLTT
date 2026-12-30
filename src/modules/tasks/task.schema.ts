import { Type } from '@sinclair/typebox';
import { Id, Timestamp, envelope, object } from '../../platform/http/schema.js';
import { errorResponses } from '../../platform/http/problem.js';

export const Status = Type.Union([
  Type.Literal('TODO'),
  Type.Literal('IN_PROGRESS'),
  Type.Literal('DONE'),
]);
const Title = Type.String({
  minLength: 1,
  maxLength: 200,
  pattern: '\\S',
  examples: ['Build a feature'],
});
const Description = Type.Union([Type.String({ maxLength: 5000 }), Type.Null()]);
export const TaskDto = object({
  id: Id,
  title: Type.String(),
  description: Description,
  status: Status,
  version: Type.Integer({ minimum: 1 }),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export const TaskResponse = envelope(TaskDto);
export const TaskParams = object({ id: Id });
export const CreateTaskBody = object({ title: Title, description: Type.Optional(Description) });
export const UpdateTaskBody = Type.Object(
  {
    expectedVersion: Type.Integer({ minimum: 1, maximum: 2147483646 }),
    title: Type.Optional(Title),
    description: Type.Optional(Description),
    status: Type.Optional(Status),
  },
  { additionalProperties: false, minProperties: 2 },
);
export const ListTaskQuery = object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 20 })),
  cursor: Type.Optional(Type.String({ minLength: 1, maxLength: 1024 })),
  status: Type.Optional(Status),
});
export const ListTaskResponse = object({
  data: Type.Array(TaskDto),
  page: object({
    nextCursor: Type.Union([Type.String(), Type.Null()]),
    hasNextPage: Type.Boolean(),
  }),
});
export const securedTask = {
  tags: ['Tasks'],
  security: [{ bearerAuth: [] }],
  response: errorResponses,
};
