import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { AppError } from '../../shared/errors.js';
import type { Task, TaskStatus } from './task.repository.js';

const Cursor = Type.Object(
  {
    v: Type.Literal(1),
    ownerId: Type.String(),
    status: Type.Union([Type.Null(), Type.String()]),
    createdAt: Type.String(),
    id: Type.String({ pattern: '^[0-9a-fA-F-]{36}$' }),
  },
  { additionalProperties: false },
);

export function encodeCursor(task: Task, ownerId: string, status?: TaskStatus): string {
  return Buffer.from(
    JSON.stringify({
      v: 1,
      ownerId,
      status: status ?? null,
      createdAt: task.createdAt.toISOString(),
      id: task.id,
    }),
  ).toString('base64url');
}
export function decodeCursor(cursor: string, ownerId: string, status?: TaskStatus) {
  try {
    if (cursor.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      !Value.Check(Cursor, value) ||
      value.ownerId !== ownerId ||
      value.status !== (status ?? null)
    )
      throw new Error();
    const createdAt = new Date(value.createdAt);
    if (
      createdAt.toISOString() !== value.createdAt ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.id)
    )
      throw new Error();
    return { createdAt, id: value.id };
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Invalid cursor for this query.');
  }
}
