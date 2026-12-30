import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { format, resolveConfig } from 'prettier';

const unavailable = async (): Promise<never> => {
  throw new Error('Contract export must not access runtime resources.');
};
const app = await buildApp({
  config: parseEnv({
    NODE_ENV: 'test',
    PORT: '3000',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'sqlserver://localhost:1433;database=build;user=build;password=build',
    AUTH_ISSUER: 'https://identity.example.com',
    AUTH_AUDIENCE: 'api',
    AUTH_JWKS_URL: 'https://identity.example.com/jwks',
    CORS_ALLOWED_ORIGINS: 'https://app.example.com',
  }),
  database: { probe: unavailable, close: async () => {} },
});
try {
  const output = await format(JSON.stringify(app.swagger()), {
    ...(await resolveConfig('docs/openapi.json')),
    parser: 'json',
  });
  if (process.argv.includes('--check')) {
    if ((await readFile('docs/openapi.json', 'utf8')) !== output)
      throw new Error('OpenAPI changed. Review and run npm run openapi:export.');
  } else {
    await mkdir('docs', { recursive: true });
    await writeFile('docs/openapi.json', output);
    console.log('Exported docs/openapi.json');
  }
} finally {
  await app.close();
}
