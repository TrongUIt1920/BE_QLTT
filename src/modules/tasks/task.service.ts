import { AppError } from '../../shared/errors.js';
import type { Principal } from '../../shared/principal.js';
import type { UnitOfWork } from '../../shared/unit-of-work.js';
import type { CreateTask, UpdateTask, TaskRepository, TaskStatus } from './task.repository.js';
import { decodeCursor, encodeCursor } from './task.cursor.js';

export function createTaskService(tasks: TaskRepository, unitOfWork: UnitOfWork) {
  return {
    create(principal: Principal, input: CreateTask) {
      return tasks.createOwned(principal.userId, { ...input, title: input.title.trim() });
    },
    async get(principal: Principal, id: string) {
      const task = await tasks.findOwned(principal.userId, id);
      if (!task) throw new AppError('NOT_FOUND', 'Task not found.');
      return task;
    },
    async list(
      principal: Principal,
      query: { limit: number; cursor?: string; status?: TaskStatus },
    ) {
      const after = query.cursor
        ? decodeCursor(query.cursor, principal.userId, query.status)
        : undefined;
      const rows = await tasks.listOwned(principal.userId, {
        limit: query.limit + 1,
        ...(query.status ? { status: query.status } : {}),
        ...(after ? { after } : {}),
      });
      const hasNextPage = rows.length > query.limit;
      const data = rows.slice(0, query.limit);
      const last = data.at(-1);
      return {
        data,
        page: {
          hasNextPage,
          nextCursor:
            hasNextPage && last ? encodeCursor(last, principal.userId, query.status) : null,
        },
      };
    },
    update(principal: Principal, id: string, input: UpdateTask) {
      return unitOfWork.run(({ tasks: transactionalTasks }) =>
        transactionalTasks.updateOwned(principal.userId, id, {
          ...input,
          ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        }),
      );
    },
    async remove(principal: Principal, id: string) {
      if (!(await tasks.deleteOwned(principal.userId, id)))
        throw new AppError('NOT_FOUND', 'Task not found.');
    },
  };
}
export type TaskService = ReturnType<typeof createTaskService>;
