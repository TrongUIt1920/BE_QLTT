import type { TaskRepository } from '../modules/tasks/index.js';
import type { UserRepository } from '../modules/users/index.js';

export interface RepositoryScope {
  tasks: TaskRepository;
  users: UserRepository;
}
export interface UnitOfWork {
  run<T>(work: (scope: RepositoryScope) => Promise<T>): Promise<T>;
}
