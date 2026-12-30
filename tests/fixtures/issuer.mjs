// Test-only identity provider; never copy this endpoint into the runtime image.
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'smoke-key', alg: 'RS256', use: 'sig' };
const server = createServer((request, response) => {
  response.setHeader('content-type', 'application/json');
  if (request.url === '/jwks') return response.end(JSON.stringify({ keys: [jwk] }));
  if (request.url === '/token') {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT', kid: 'smoke-key' })}.${encode({ iss: 'http://issuer:8081', aud: 'backend-api', sub: 'smoke-user', exp: Math.floor(Date.now() / 1000) + 3600 })}`;
    return response.end(
      JSON.stringify({
        token: `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url')}`,
      }),
    );
  }
  response.writeHead(404).end('{}');
});
server.listen(8081, '0.0.0.0');
process.once('SIGTERM', () => server.close());
