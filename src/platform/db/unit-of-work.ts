import type { PrismaClient } from '../../generated/prisma/client.js';
import { createPrismaTaskRepository } from '../../modules/tasks/index.js';
import { createPrismaUserRepository } from '../../modules/users/index.js';
import type { RepositoryScope, UnitOfWork } from '../../shared/unit-of-work.js';
import { translateDatabaseError } from './errors.js';

export function createRepositories(db: PrismaClient): RepositoryScope {
  return { tasks: createPrismaTaskRepository(db), users: createPrismaUserRepository(db) };
}
// https://www.prisma.io/docs/orm/v7/prisma-client/queries/transactions
export function createUnitOfWork(db: PrismaClient): UnitOfWork {
  return {
    async run(work) {
      try {
        return await db.$transaction(
          (tx) =>
            work({
              tasks: createPrismaTaskRepository(tx),
              users: createPrismaUserRepository(tx),
            }),
          { maxWait: 3000, timeout: 5000 },
        );
      } catch (error) {
        return translateDatabaseError(error);
      }
    },
  };
}
