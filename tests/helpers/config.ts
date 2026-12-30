import { parseEnv } from '../../src/config/env.js';
export const validEnv = {
  NODE_ENV: 'test',
  LIBRARY_ADMIN_PASSWORD: 'TestOnlyAdmin789',
  LIBRARY_STAFF_PASSWORD: 'TestOnlyStaff789',
  PORT: '3000',
  LOG_LEVEL: 'silent',
  DATABASE_URL:
    'sqlserver://localhost:1433;database=app_test;user=app;password=secret;encrypt=true;trustServerCertificate=true',
  AUTH_ISSUER: 'http://127.0.0.1:8081',
  AUTH_AUDIENCE: 'backend-api',
  AUTH_JWKS_URL: 'http://127.0.0.1:8081/jwks',
  CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
};
export const testConfig = () => parseEnv(validEnv);
