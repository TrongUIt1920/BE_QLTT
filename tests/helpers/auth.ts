import { generateKeyPairSync } from 'node:crypto';
import { createSigner } from 'fast-jwt';
import { createJwtAuthenticator } from '../../src/platform/http/auth.js';
import { testConfig } from './config.js';

export const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const publicJwk = {
  ...pair.publicKey.export({ format: 'jwk' }),
  kid: 'test-key',
  alg: 'RS256',
  use: 'sig',
};
export function signToken(
  overrides: Record<string, unknown> = {},
  key = pair.privateKey,
  kid = 'test-key',
) {
  return createSigner({
    key: key.export({ format: 'pem', type: 'pkcs8' }).toString(),
    algorithm: 'RS256',
    kid,
  })({
    sub: 'user-a',
    iss: testConfig().authIssuer,
    aud: testConfig().authAudience,
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...overrides,
  });
}
export function testAuthenticator() {
  return createJwtAuthenticator(testConfig(), async () => Response.json({ keys: [publicJwk] }));
}
export const bearer = (subject = 'user-a') => ({
  authorization: `Bearer ${signToken({ sub: subject })}`,
});
