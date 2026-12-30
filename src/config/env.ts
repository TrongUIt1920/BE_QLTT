import { parseSqlServerUrl } from './sql-server.js';

export interface Config {
  environment: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: 'silent' | 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
  serviceName: string;
  database: NonNullable<ReturnType<typeof parseSqlServerUrl>>;
  poolMax: number;
  dbConnectTimeoutMs: number;
  dbStatementTimeoutMs: number;
  authIssuer: string;
  authAudience: string;
  authJwksUrl: string;
  corsOrigins: string[];
  trustProxy: false | string[];
  bodyLimitBytes: number;
  rateLimitMax: number;
  rateLimitWindowMs: number;
  healthTimeoutMs: number;
  shutdownGraceMs: number;
  docsEnabled: boolean;
  metricsEnabled: boolean;
  metricsToken: string;
}

// Only this runtime module reads process.env. Never include values in configuration errors.
export function parseEnv(env: Record<string, string | undefined> = process.env): Config {
  const invalid = new Set<string>();
  const required = (name: string) => {
    const value = env[name]?.trim() ?? '';
    if (!value) invalid.add(name);
    return value;
  };
  const integer = (name: string, fallback: number | undefined, min: number, max: number) => {
    const value = env[name] ?? (fallback === undefined ? required(name) : String(fallback));
    const number = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < min || number > max)
      invalid.add(name);
    return number;
  };
  const bool = (name: string, fallback: boolean) => {
    const value = env[name] ?? String(fallback);
    if (value !== 'true' && value !== 'false') invalid.add(name);
    return value === 'true';
  };
  const environment = required('NODE_ENV');
  if (!['development', 'test', 'production'].includes(environment)) invalid.add('NODE_ENV');
  const production = environment === 'production';
  const logLevel = required('LOG_LEVEL');
  if (!['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'].includes(logLevel))
    invalid.add('LOG_LEVEL');
  const url = (name: string, protocols: string[]) => {
    const value = required(name);
    try {
      const parsed = new URL(value);
      if (!protocols.includes(parsed.protocol) || parsed.hash) invalid.add(name);
      if (parsed.username || parsed.password) invalid.add(name);
    } catch {
      invalid.add(name);
    }
    return value;
  };
  const corsOrigins = required('CORS_ALLOWED_ORIGINS')
    .split(',')
    .map((value) => value.trim());
  for (const origin of corsOrigins) {
    try {
      const parsed = new URL(origin);
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.origin !== origin ||
        (production && parsed.protocol !== 'https:')
      )
        invalid.add('CORS_ALLOWED_ORIGINS');
    } catch {
      invalid.add('CORS_ALLOWED_ORIGINS');
    }
  }
  const docsEnabled = bool('DOCS_ENABLED', !production && environment !== 'test');
  if (production && docsEnabled) invalid.add('DOCS_ENABLED');
  const metricsEnabled = bool('METRICS_ENABLED', false);
  const metricsToken = env.METRICS_TOKEN ?? '';
  if (metricsEnabled && metricsToken.length < (production ? 32 : 16)) invalid.add('METRICS_TOKEN');
  const proxy = env.TRUST_PROXY?.trim();
  if (proxy === 'true' || proxy === '*') invalid.add('TRUST_PROXY');
  const database = parseSqlServerUrl(required('DATABASE_URL'), production);
  if (!database) invalid.add('DATABASE_URL');
  // Only the isolated example tests use OIDC. Validate all fields if configured.
  const oidc = ['AUTH_ISSUER', 'AUTH_AUDIENCE', 'AUTH_JWKS_URL'].some((k) => env[k] !== undefined);
  const authIssuer = oidc ? url('AUTH_ISSUER', production ? ['https:'] : ['https:', 'http:']) : '';
  if (authIssuer.length > 340) invalid.add('AUTH_ISSUER');
  const config = {
    environment: environment as Config['environment'],
    host: env.HOST ?? '127.0.0.1',
    port: integer('PORT', undefined, 1, 65535),
    logLevel: logLevel as Config['logLevel'],
    serviceName: env.SERVICE_NAME ?? 'backend-api',

    poolMax: integer('DB_POOL_MAX', 10, 1, 100),
    dbConnectTimeoutMs: integer('DB_CONNECT_TIMEOUT_MS', 3000, 100, 30000),
    dbStatementTimeoutMs: integer('DB_STATEMENT_TIMEOUT_MS', 5000, 100, 60000),
    authIssuer,
    authAudience: oidc ? required('AUTH_AUDIENCE') : '',
    authJwksUrl: oidc ? url('AUTH_JWKS_URL', production ? ['https:'] : ['https:', 'http:']) : '',
    corsOrigins,
    trustProxy: proxy ? proxy.split(',').map((value) => value.trim()) : false,
    bodyLimitBytes: integer('BODY_LIMIT_BYTES', 1048576, 1024, 10485760),
    rateLimitMax: integer('RATE_LIMIT_MAX', 100, 1, 100000),
    rateLimitWindowMs: integer('RATE_LIMIT_WINDOW_MS', 60000, 1000, 3600000),
    healthTimeoutMs: integer('HEALTH_TIMEOUT_MS', 1500, 100, 10000),
    shutdownGraceMs: integer('SHUTDOWN_GRACE_MS', 20000, 100, 120000),
    docsEnabled,
    metricsEnabled,
    metricsToken,
  } satisfies Omit<Config, 'database'>;
  if (invalid.size || !database)
    throw new Error(`Invalid configuration: ${[...invalid].sort().join(', ')}`);
  return Object.freeze({ ...config, database });
}
