import type { Prisma } from '../../generated/prisma/client.js';
import type { UserRepository } from './user.repository.js';
import { translateDatabaseError } from '../../platform/db/errors.js';

const select = { id: true, displayName: true, createdAt: true } satisfies Prisma.UserSelect;
export function createPrismaUserRepository(
  db: Pick<Prisma.TransactionClient, 'user'>,
): UserRepository {
  return {
    async resolveIdentity(identity) {
      try {
        return await db.user.upsert({
          where: { issuer_subject: { issuer: identity.issuer, subject: identity.subject } },
          create: { issuer: identity.issuer, subject: identity.subject },
          update: {},
          select,
        });
      } catch (error) {
        // An empty update can use a client-side upsert. Resolve the concurrent-create winner.
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2002'
        ) {
          const user = await db.user.findUnique({ where: { issuer_subject: identity }, select });
          if (user) return user;
        }
        return translateDatabaseError(error);
      }
    },
    findById(id) {
      return db.user.findUnique({ where: { id }, select });
    },
  };
}
