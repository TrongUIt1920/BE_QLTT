import { buildApp, type AppDependencies } from '../../src/app.js';
import { createTaskService } from '../../src/modules/tasks/index.js';
import { createUserService } from '../../src/modules/users/index.js';
import { createMemoryStore } from './memory-store.js';
import { testConfig } from './config.js';
import { testAuthenticator } from './auth.js';

export async function createTestApp(
  overrides: Partial<AppDependencies> & Partial<AppDependencies['examples']> = {},
) {
  const store = createMemoryStore();
  const app = await buildApp({
    config: testConfig(),
    examples: {
      auth: overrides.auth ?? testAuthenticator(),
      tasks: overrides.tasks ?? createTaskService(store.tasks, store.unitOfWork),
      users: createUserService(store.users),
    },
    database: { probe: async () => {}, close: async () => {} },
    ...overrides,
  });
  return { app, store };
}
