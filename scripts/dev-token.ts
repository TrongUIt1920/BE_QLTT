import { readFile } from 'node:fs/promises';
import { createSigner } from 'fast-jwt';
import 'dotenv/config';

if (process.env.NODE_ENV === 'production')
  throw new Error('Development tokens are forbidden in production.');
const key = await readFile('.local/dev-private.pem', 'utf8');
const token = createSigner({
  key,
  algorithm: 'RS256',
  kid: 'local-dev',
  expiresIn: 3600000,
  iss: process.env.AUTH_ISSUER ?? 'http://127.0.0.1:8081',
  aud: process.env.AUTH_AUDIENCE ?? 'backend-api',
})({ sub: process.argv[2] ?? 'demo-user' });
console.log(token);
