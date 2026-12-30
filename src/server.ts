import { parseEnv } from './config/env.js';
import { buildApp } from './app.js';
import { createDatabase } from './platform/db/client.js';
import { createShutdown } from './platform/shutdown.js';

async function main() {
  const config = parseEnv();
  const database = createDatabase(config);
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  try {
    await database.probe();
    const health = { ready: true };
    app = await buildApp({
      config,
      database,
      health,
    });
    const shutdown = createShutdown(app, health, config.shutdownGraceMs, () => process.exit(1));
    const stop = (reason: string, failed = false) => {
      if (failed) process.exitCode = 1;
      void shutdown(reason).catch(() => {
        process.exit(1);
      });
    };
    process.once('SIGINT', () => stop('SIGINT'));
    process.once('SIGTERM', () => stop('SIGTERM'));
    process.once('uncaughtException', () => stop('uncaughtException', true));
    process.once('unhandledRejection', () => stop('unhandledRejection', true));
    database.onError(() => stop('databasePoolError', true));
    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    if (app) await app.close();
    else await database.close();
    throw error;
  }
}
void main().catch((error: unknown) => {
  // Configuration errors contain field names only. Startup DB errors may contain secrets.
  console.error(
    error instanceof Error && error.message.startsWith('Invalid configuration:')
      ? error.message
      : 'Startup failed. Check configuration and database availability.',
  );
  process.exitCode = 1;
});
