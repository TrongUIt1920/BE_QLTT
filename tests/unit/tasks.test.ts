import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createTaskService } from '../../src/modules/tasks/index.js';
import { createMemoryStore } from '../helpers/memory-store.js';

describe('task use cases', () => {
  it('paginates ties by id without duplicates and survives deletion of the cursor row', async () => {
    const store = createMemoryStore();
    const tasks = createTaskService(store.tasks, store.unitOfWork);
    const principal = { userId: randomUUID() };
    for (let i = 0; i < 5; i++) {
      const task = await tasks.create(principal, { title: `Task ${i}` });
      task.createdAt = new Date('2026-01-01T00:00:00.000Z');
    }
    const first = await tasks.list(principal, { limit: 2 });
    expect(first.data).toHaveLength(2);
    expect(first.page.hasNextPage).toBe(true);
    const lastOfFirst = first.data.at(-1)!;
    await tasks.remove(principal, lastOfFirst.id);
    const second = await tasks.list(principal, { limit: 2, cursor: first.page.nextCursor! });
    const third = await tasks.list(principal, { limit: 2, cursor: second.page.nextCursor! });
    const ids = [...first.data, ...second.data, ...third.data].map((task) => task.id);
    expect(new Set(ids).size).toBe(5);
    expect(third.page).toEqual({ nextCursor: null, hasNextPage: false });
  });
  it('binds cursors to owner and filter and rejects malformed data', async () => {
    const store = createMemoryStore();
    const tasks = createTaskService(store.tasks, store.unitOfWork);
    const principal = { userId: randomUUID() };
    await tasks.create(principal, { title: 'First' });
    await tasks.create(principal, { title: 'Second' });
    const first = await tasks.list(principal, { limit: 1 });
    await expect(
      tasks.list({ userId: randomUUID() }, { limit: 1, cursor: first.page.nextCursor! }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      tasks.list(principal, { limit: 1, status: 'DONE', cursor: first.page.nextCursor! }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    for (const cursor of ['not-json', '*', Buffer.from('{}').toString('base64url')]) {
      await expect(tasks.list(principal, { limit: 1, cursor })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
  });
  it('preserves description when omitted and explicitly clears it with null', async () => {
    const store = createMemoryStore();
    const tasks = createTaskService(store.tasks, store.unitOfWork);
    const principal = { userId: randomUUID() };
    const created = await tasks.create(principal, { title: 'First', description: 'Keep me' });
    expect(
      (await tasks.update(principal, created.id, { expectedVersion: 1, status: 'DONE' }))
        .description,
    ).toBe('Keep me');
    expect(
      (await tasks.update(principal, created.id, { expectedVersion: 2, description: null }))
        .description,
    ).toBeNull();
  });
});
