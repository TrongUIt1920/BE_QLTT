import { createPublicKey } from 'node:crypto';
import { createVerifier } from 'fast-jwt';
import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { Config } from '../../config/env.js';
import type { Identity } from '../../shared/principal.js';
import { AppError } from '../../shared/errors.js';

export interface Authenticator {
  authenticate(authorization: string | undefined): Promise<Identity>;
}
const Jwk = Type.Object({
  kty: Type.Literal('RSA'),
  kid: Type.String({ minLength: 1, maxLength: 200 }),
  n: Type.String({ minLength: 342, maxLength: 1400, pattern: '^[A-Za-z0-9_-]+$' }),
  e: Type.String({ minLength: 1, maxLength: 16, pattern: '^[A-Za-z0-9_-]+$' }),
  alg: Type.Optional(Type.Literal('RS256')),
  use: Type.Optional(Type.Literal('sig')),
  key_ops: Type.Optional(Type.Array(Type.String(), { maxItems: 10 })),
});
const Jwks = Type.Object({ keys: Type.Array(Type.Unknown(), { minItems: 1, maxItems: 20 }) });
const Claims = Type.Object({
  sub: Type.String({ minLength: 1, maxLength: 255 }),
  iss: Type.String(),
  exp: Type.Number(),
});

// Signature and registered claim checks are delegated to fast-jwt; keys only come from config.
// https://nearform.github.io/fast-jwt/#createverifier
export function createJwtAuthenticator(
  config: Config,
  fetcher: typeof fetch = fetch,
): Authenticator {
  let keys = new Map<string, string>();
  let expires = 0;
  let nextRefresh = 0;
  let pending: Promise<void> | undefined;
  let providerUnavailable = false;
  async function refresh() {
    if (pending) return pending;
    if (Date.now() < nextRefresh) {
      if (providerUnavailable && Date.now() >= expires)
        throw new AppError('UNAVAILABLE', 'Identity provider temporarily unavailable.');
      return;
    }
    nextRefresh = Date.now() + 30000;
    pending = (async () => {
      try {
        const response = await fetcher(config.authJwksUrl, {
          signal: AbortSignal.timeout(3000),
          redirect: 'error',
          headers: { accept: 'application/json' },
        });
        if (!response.ok || !response.body) throw new Error();
        // Enforce the bound while streaming; Content-Length alone is not trustworthy.
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 65536) throw new Error();
            chunks.push(value);
          }
        } finally {
          await reader.cancel();
        }
        const document: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!Value.Check(Jwks, document)) throw new Error();
        const replacement = new Map<string, string>();
        for (const jwk of document.keys) {
          // Providers may also publish EC/encryption keys; select only supported signing keys.
          if (!Value.Check(Jwk, jwk) || (jwk.key_ops && !jwk.key_ops.includes('verify'))) continue;
          if (replacement.has(jwk.kid)) throw new Error();
          const key = createPublicKey({ key: jwk, format: 'jwk' });
          if ((key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw new Error();
          replacement.set(jwk.kid, key.export({ format: 'pem', type: 'spki' }).toString());
        }
        if (!replacement.size) throw new Error();
        keys = replacement;
        expires = Date.now() + 300000;
        providerUnavailable = false;
      } catch {
        providerUnavailable = true;
        throw new AppError('UNAVAILABLE', 'Identity provider temporarily unavailable.');
      }
    })().finally(() => {
      pending = undefined;
    });
    return pending;
  }
  const verify = createVerifier({
    algorithms: ['RS256'],
    allowedIss: config.authIssuer,
    allowedAud: config.authAudience,
    requiredClaims: ['sub', 'iss', 'aud', 'exp'],
    clockTolerance: 1000,
    cache: false,
    key: async (token: { header: Record<string, unknown> }) => {
      const kid: unknown = token.header.kid;
      if (token.header.alg !== 'RS256' || typeof kid !== 'string' || kid.length > 200)
        throw new AppError('UNAUTHORIZED', 'Invalid access token.');
      if (Date.now() >= expires || !keys.has(kid)) await refresh();
      const key = keys.get(kid);
      if (!key || Date.now() >= expires)
        throw new AppError('UNAUTHORIZED', 'Invalid access token.');
      return key;
    },
  });
  return {
    async authenticate(authorization) {
      const match =
        authorization?.length && authorization.length <= 8200
          ? /^Bearer ([A-Za-z0-9_.-]+)$/i.exec(authorization)
          : null;
      if (!match?.[1]) throw new AppError('UNAUTHORIZED', 'A bearer access token is required.');
      try {
        const payload: unknown = await verify(match[1]);
        // SQL Server pads text for equality, even under binary collation.
        if (!Value.Check(Claims, payload) || payload.sub.endsWith(' ')) throw new Error();
        return { issuer: config.authIssuer, subject: payload.sub };
      } catch (error) {
        // fast-jwt wraps asynchronous key errors; avoid disclosing token/key details.
        if (error instanceof AppError && error.code === 'UNAVAILABLE') throw error;
        if (
          typeof error === 'object' &&
          error !== null &&
          'originalError' in error &&
          error.originalError instanceof AppError &&
          error.originalError.code === 'UNAVAILABLE'
        )
          throw error.originalError;
        throw new AppError('UNAUTHORIZED', 'Invalid or expired access token.');
      }
    },
  };
}
