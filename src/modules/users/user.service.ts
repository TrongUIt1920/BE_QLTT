import { AppError } from '../../shared/errors.js';
import type { Principal, Identity } from '../../shared/principal.js';
import type { UserRepository } from './user.repository.js';

export function createUserService(users: UserRepository) {
  return {
    resolveIdentity(identity: Identity) {
      return users.resolveIdentity(identity);
    },
    async me(principal: Principal) {
      const user = await users.findById(principal.userId);
      if (!user) throw new AppError('NOT_FOUND', 'User not found.');
      return user;
    },
  };
}
export type UserService = ReturnType<typeof createUserService>;
