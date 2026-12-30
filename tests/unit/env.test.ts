import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import { validEnv } from '../helpers/config.js';

describe('configuration boundary', () => {
  it('parses numeric limits and keeps proxy trust disabled by default', () => {
    expect(parseEnv(validEnv)).toMatchObject({ port: 3000, trustProxy: false, poolMax: 10 });
  });
  it('reads a SQL Server login with a braced password and optional port', () => {
    const DATABASE_URL = 'sqlserver://db;password={p;a=ss};user=app;database=QLTHUVIEN;';
    expect(parseEnv({ ...validEnv, DATABASE_URL }).database).toEqual({
      server: 'db',
      port: 1433,
      database: 'QLTHUVIEN',
      user: 'app',
      password: 'p;a=ss',
      options: { encrypt: true, trustServerCertificate: false },
    });
  });
  it.each([
    'postgresql://localhost/old',
    'sqlserver://db:65536;database=test;user=app;password=x',
    'sqlserver://db;database=test;user=app;password={unclosed',
    'sqlserver://db;user=app;password=x',
    validEnv.DATABASE_URL + ';database=other',
    validEnv.DATABASE_URL + ';schema=other',
  ])('rejects malformed or ambiguous database target %#', (DATABASE_URL) => {
    expect(() => parseEnv({ ...validEnv, DATABASE_URL })).toThrow(
      /^Invalid configuration: DATABASE_URL$/,
    );
  });
  it('requires certificate verification in production', () => {
    const env = {
      ...validEnv,
      NODE_ENV: 'production',
      AUTH_ISSUER: 'https://idp.test',
      AUTH_JWKS_URL: 'https://idp.test/keys',
      CORS_ALLOWED_ORIGINS: 'https://app.test',
    };
    expect(() => parseEnv(env)).toThrow('DATABASE_URL');
    expect(
      parseEnv({ ...env, DATABASE_URL: 'sqlserver://db;database=app;user=app;password=x' }).database
        .options.encrypt,
    ).toBe(true);
  });
  it('rejects missing required configuration without echoing secrets', () => {
    expect(() => parseEnv({ DATABASE_URL: 'secret-password' })).toThrow('Invalid configuration');
    expect(() => parseEnv({ DATABASE_URL: 'secret-password' })).not.toThrow('secret-password');
  });
  it.each(['0', '-1', '3.5', 'NaN', '65536'])('rejects invalid port %s', (PORT) => {
    expect(() => parseEnv({ ...validEnv, PORT })).toThrow();
  });
  it('requires HTTPS identity endpoints and disables docs in production', () => {
    expect(() => parseEnv({ ...validEnv, NODE_ENV: 'production' })).toThrow();
  });
  it.each(['*', 'https://example.com/path', 'https://user:pass@example.com'])(
    'rejects unsafe CORS origin %s',
    (origin) => {
      expect(() => parseEnv({ ...validEnv, CORS_ALLOWED_ORIGINS: origin })).toThrow();
    },
  );
});
