import type { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../shared/errors.js';
import { translateDatabaseError } from '../../platform/db/errors.js';
import type { Task, TaskRepository } from './task.repository.js';

const select = {
  id: true,
  ownerId: true,
  title: true,
  description: true,
  status: true,
  version: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TaskSelect;

// SQL Server enforces this set with a CHECK constraint rather than a Prisma enum.
function toTask(row: Prisma.TaskGetPayload<{ select: typeof select }>): Task {
  const { status } = row;
  if (status !== 'TODO' && status !== 'IN_PROGRESS' && status !== 'DONE')
    throw new Error('Invalid persisted task status.');
  return { ...row, status };
}

export function createPrismaTaskRepository(
  db: Pick<Prisma.TransactionClient, 'task'>,
): TaskRepository {
  return {
    async createOwned(ownerId, input) {
      try {
        return toTask(await db.task.create({ data: { ownerId, ...input }, select }));
      } catch (error) {
        return translateDatabaseError(error);
      }
    },
    async findOwned(ownerId, id) {
      const row = await db.task.findFirst({ where: { id, ownerId }, select });
      return row ? toTask(row) : null;
    },
    async listOwned(ownerId, query) {
      const rows = await db.task.findMany({
        where: {
          ownerId,
          ...(query.status ? { status: query.status } : {}),
          ...(query.after
            ? {
                OR: [
                  { createdAt: { lt: query.after.createdAt } },
                  { createdAt: query.after.createdAt, id: { lt: query.after.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit,
        select,
      });
      return rows.map(toTask);
    },
    async updateOwned(ownerId, id, input) {
      try {
        const { expectedVersion, ...changes } = input;
        // The service runs both statements in one transaction. The conditional
        // write holds its lock until the updated row has been read.
        const { count } = await db.task.updateMany({
          where: { id, ownerId, version: expectedVersion },
          data: { ...changes, version: { increment: 1 } },
        });
        const row = await db.task.findFirst({ where: { id, ownerId }, select });
        if (count && row) return toTask(row);
        if (!row) throw new AppError('NOT_FOUND', 'Task not found.');
        throw new AppError('CONFLICT', 'Task changed. Read the latest version and retry.');
      } catch (error) {
        return translateDatabaseError(error);
      }
    },
    async deleteOwned(ownerId, id) {
      const result = await db.task.deleteMany({ where: { id, ownerId } });
      return result.count > 0;
    },
  };
}
