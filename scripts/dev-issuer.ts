import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';

if (process.env.NODE_ENV === 'production')
  throw new Error('Development issuer is forbidden in production.');
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
await mkdir('.local', { recursive: true });
await writeFile('.local/dev-private.pem', privateKey.export({ format: 'pem', type: 'pkcs8' }), {
  mode: 0o600,
});
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'local-dev', alg: 'RS256', use: 'sig' };
const server = createServer((request, response) => {
  if (request.url !== '/.well-known/jwks.json') {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify({ keys: [jwk] }));
});
server.listen(8081, '127.0.0.1', () =>
  console.log(
    'Development JWKS: http://127.0.0.1:8081/.well-known/jwks.json\nRun npm run auth:token in another terminal. Keys rotate when this process restarts.',
  ),
);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close());
