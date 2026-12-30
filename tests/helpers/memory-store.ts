import { randomUUID } from 'node:crypto';
import type { Task, TaskRepository } from '../../src/modules/tasks/index.js';
import type { UserProfile, UserRepository } from '../../src/modules/users/index.js';
import type { Identity } from '../../src/shared/principal.js';
import type { UnitOfWork } from '../../src/shared/unit-of-work.js';
import { AppError } from '../../src/shared/errors.js';

// For small HTTP/service tests only. Integration tests never substitute this for SQL Server.
export function createMemoryStore() {
  const userRows = new Map<string, UserProfile & Identity>();
  const taskRows = new Map<string, Task>();
  const users: UserRepository = {
    async resolveIdentity(identity) {
      const existing = [...userRows.values()].find(
        (user) => user.issuer === identity.issuer && user.subject === identity.subject,
      );
      if (existing) return existing;
      const user = { ...identity, id: randomUUID(), displayName: null, createdAt: new Date() };
      userRows.set(user.id, user);
      return user;
    },
    async findById(id) {
      return userRows.get(id) ?? null;
    },
  };
  const tasks: TaskRepository = {
    async createOwned(ownerId, input) {
      const task: Task = {
        id: randomUUID(),
        ownerId,
        title: input.title,
        description: input.description ?? null,
        status: 'TODO',
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      taskRows.set(task.id, task);
      return task;
    },
    async findOwned(ownerId, id) {
      const task = taskRows.get(id);
      return task?.ownerId === ownerId ? task : null;
    },
    async listOwned(ownerId, query) {
      return [...taskRows.values()]
        .filter(
          (task) =>
            task.ownerId === ownerId &&
            (!query.status || task.status === query.status) &&
            (!query.after ||
              task.createdAt < query.after.createdAt ||
              (task.createdAt.getTime() === query.after.createdAt.getTime() &&
                task.id < query.after.id)),
        )
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            (b.id > a.id ? 1 : b.id < a.id ? -1 : 0),
        )
        .slice(0, query.limit);
    },
    async updateOwned(ownerId, id, input) {
      const task = await tasks.findOwned(ownerId, id);
      if (!task) throw new AppError('NOT_FOUND', 'Task not found.');
      if (task.version !== input.expectedVersion) throw new AppError('CONFLICT', 'Task changed.');
      const { expectedVersion, ...changes } = input;
      const updated = { ...task, ...changes, version: expectedVersion + 1, updatedAt: new Date() };
      taskRows.set(id, updated);
      return updated;
    },
    async deleteOwned(ownerId, id) {
      return (await tasks.findOwned(ownerId, id)) ? taskRows.delete(id) : false;
    },
  };
  const unitOfWork: UnitOfWork = { run: (work) => work({ tasks, users }) };
  return { tasks, users, unitOfWork, taskRows, userRows };
}
