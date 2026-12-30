import type { FastifyInstance } from 'fastify';
import type { TypeBoxProvider } from '../../platform/http/schema.js';
import type { Task, TaskService } from './index.js';
import {
  TaskParams,
  CreateTaskBody,
  UpdateTaskBody,
  ListTaskQuery,
  TaskResponse,
  ListTaskResponse,
  securedTask,
} from './task.schema.js';

const toDto = (task: Task) => ({
  id: task.id,
  title: task.title,
  description: task.description,
  status: task.status,
  version: task.version,
  createdAt: task.createdAt.toISOString(),
  updatedAt: task.updatedAt.toISOString(),
});

export function registerTaskRoutes(instance: FastifyInstance, tasks: TaskService) {
  const app = instance.withTypeProvider<TypeBoxProvider>();
  app.post(
    '/tasks',
    {
      schema: {
        ...securedTask,
        operationId: 'createTask',
        summary: 'Create an owned task',
        body: CreateTaskBody,
        response: { ...securedTask.response, 201: TaskResponse },
      },
    },
    async (request, reply) => {
      const task = await tasks.create(request.principal, request.body);
      return reply
        .code(201)
        .header('location', `/api/v1/tasks/${task.id}`)
        .send({ data: toDto(task) });
    },
  );
  app.get(
    '/tasks',
    {
      schema: {
        ...securedTask,
        operationId: 'listTasks',
        summary: 'List owned tasks, newest first',
        querystring: ListTaskQuery,
        response: { ...securedTask.response, 200: ListTaskResponse },
      },
    },
    async (request) => {
      const page = await tasks.list(request.principal, {
        ...request.query,
        limit: request.query.limit ?? 20,
      });
      return { data: page.data.map(toDto), page: page.page };
    },
  );
  app.get(
    '/tasks/:id',
    {
      schema: {
        ...securedTask,
        operationId: 'getTask',
        summary: 'Get an owned task',
        params: TaskParams,
        response: { ...securedTask.response, 200: TaskResponse },
      },
    },
    async (request) => ({ data: toDto(await tasks.get(request.principal, request.params.id)) }),
  );
  app.patch(
    '/tasks/:id',
    {
      schema: {
        ...securedTask,
        operationId: 'updateTask',
        summary: 'Update using the current expectedVersion',
        params: TaskParams,
        body: UpdateTaskBody,
        response: { ...securedTask.response, 200: TaskResponse },
      },
    },
    async (request) => ({
      data: toDto(await tasks.update(request.principal, request.params.id, request.body)),
    }),
  );
  app.delete(
    '/tasks/:id',
    {
      schema: {
        ...securedTask,
        operationId: 'deleteTask',
        summary: 'Delete an owned task',
        params: TaskParams,
        response: {
          ...securedTask.response,
          204: { type: 'null', description: 'Task deleted; empty body' },
        },
      },
    },
    async (request, reply) => {
      await tasks.remove(request.principal, request.params.id);
      return reply.code(204).send();
    },
  );
}
