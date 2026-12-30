import { PrismaMssql } from '@prisma/adapter-mssql';
import type { ConnectionPool } from 'mssql';
import { PrismaClient } from '../../generated/prisma/client.js';
import type { Config } from '../../config/env.js';

// The adapter creates and closes its own pool. Observe that same pool for metrics.
class SqlServerAdapter extends PrismaMssql {
  pool?: ConnectionPool;

  override async connect() {
    const adapter = await super.connect();
    this.pool = adapter.underlyingDriver();
    return adapter;
  }
}

export function createDatabase(config: Config) {
  let onError: ((error: unknown) => void) | undefined;
  const adapter = new SqlServerAdapter(
    {
      ...config.database,
      options: { ...config.database.options, appName: config.serviceName, useUTC: true },
      pool: { max: config.poolMax, idleTimeoutMillis: 30000 },
      connectionTimeout: config.dbConnectTimeoutMs,
      requestTimeout: config.dbStatementTimeoutMs,
    },
    { onPoolError: (error) => onError?.(error) },
  );
  const client = new PrismaClient({ adapter });
  let closing: Promise<void> | undefined;
  return {
    client,
    async probe() {
      await client.$queryRaw`SELECT 1 AS ok`;
    },
    poolStats() {
      const pool = adapter.pool;
      return { total: pool?.size ?? 0, idle: pool?.available ?? 0, waiting: pool?.pending ?? 0 };
    },
    onError(handler: (error: unknown) => void) {
      onError = handler;
    },
    close() {
      return (closing ??= client.$disconnect());
    },
  };
}
