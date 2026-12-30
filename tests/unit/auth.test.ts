import { generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSigner } from 'fast-jwt';
import { createJwtAuthenticator } from '../../src/platform/http/auth.js';
import { testConfig } from '../helpers/config.js';
import { pair, publicJwk, signToken, testAuthenticator } from '../helpers/auth.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('JWT verification against trusted JWKS', () => {
  it('accepts a signed access token and maps only the stable identity', async () => {
    expect(await testAuthenticator().authenticate(`Bearer ${signToken()}`)).toEqual({
      issuer: testConfig().authIssuer,
      subject: 'user-a',
    });
  });
  it.each([
    { exp: 1 },
    { iss: 'https://attacker.test' },
    { aud: 'another-api' },
    { nbf: Math.floor(Date.now() / 1000) + 3600 },
    { sub: '' },
    { sub: 'user-a ' },
    { exp: undefined },
    { sub: undefined },
  ])('rejects invalid required claims %j', async (claims) => {
    await expect(
      testAuthenticator().authenticate(`Bearer ${signToken(claims)}`),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
  it('rejects an invalid signature', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    await expect(
      testAuthenticator().authenticate(`Bearer ${signToken({}, other.privateKey)}`),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
  it.each([undefined, 'Basic abc', 'Bearer broken', 'Bearer ' + 'a'.repeat(9000)])(
    'rejects malformed credential',
    async (header) => {
      await expect(testAuthenticator().authenticate(header)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
    },
  );
  it('caches keys and shares concurrent JWKS fetches', async () => {
    const fetcher = vi.fn(async () => Response.json({ keys: [publicJwk] }));
    const auth = createJwtAuthenticator(testConfig(), fetcher);
    await Promise.all(Array.from({ length: 5 }, () => auth.authenticate(`Bearer ${signToken()}`)));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('classifies a trusted provider outage as 503 without leaking details', async () => {
    const auth = createJwtAuthenticator(testConfig(), async () => {
      throw new Error('sensitive upstream URL');
    });
    await expect(auth.authenticate(`Bearer ${signToken()}`)).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
  });
  it('rejects symmetric algorithm confusion and unsigned tokens', async () => {
    const symmetric = createSigner({ key: 'test-only-symmetric-key', algorithm: 'HS256' })({
      sub: 'user-a',
    });
    await expect(testAuthenticator().authenticate(`Bearer ${symmetric}`)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    const unsigned =
      Buffer.from('{"alg":"none"}').toString('base64url') +
      '.' +
      Buffer.from('{"sub":"user-a"}').toString('base64url') +
      '.';
    await expect(testAuthenticator().authenticate(`Bearer ${unsigned}`)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });
  it('selects supported signing keys from a mixed provider keyset', async () => {
    const auth = createJwtAuthenticator(testConfig(), async () =>
      Response.json({ keys: [{ kty: 'EC', kid: 'another-algorithm' }, publicJwk] }),
    );
    expect((await auth.authenticate(`Bearer ${signToken()}`)).subject).toBe('user-a');
  });
  it('refreshes a rotated kid after cooldown and avoids unknown-kid fetch floods', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetcher = vi.fn(async () => Response.json({ keys: [publicJwk] }));
    const auth = createJwtAuthenticator(testConfig(), fetcher);
    await auth.authenticate(`Bearer ${signToken()}`);
    fetcher.mockImplementation(async () =>
      Response.json({ keys: [{ ...publicJwk, kid: 'rotated' }] }),
    );
    const rotated = `Bearer ${signToken({}, pair.privateKey, 'rotated')}`;
    await expect(auth.authenticate(rotated)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30001);
    expect((await auth.authenticate(rotated)).subject).toBe('user-a');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('does not accept stale keys during a provider outage and can recover', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetcher = vi.fn(async () => Response.json({ keys: [publicJwk] }));
    const auth = createJwtAuthenticator(testConfig(), fetcher);
    const token = `Bearer ${signToken()}`;
    await auth.authenticate(token);
    vi.advanceTimersByTime(300001);
    fetcher.mockRejectedValue(new Error('outage'));
    await expect(auth.authenticate(token)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(auth.authenticate(token)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(fetcher).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(30001);
    fetcher.mockImplementation(async () => Response.json({ keys: [publicJwk] }));
    expect((await auth.authenticate(token)).subject).toBe('user-a');
  });
  it('bounds provider documents and rejects ambiguous duplicate keys', async () => {
    for (const response of [
      () => new Response('x'.repeat(65537)),
      () => Response.json({ keys: [publicJwk, publicJwk] }),
    ]) {
      const auth = createJwtAuthenticator(testConfig(), async () => response());
      await expect(auth.authenticate(`Bearer ${signToken()}`)).rejects.toMatchObject({
        code: 'UNAVAILABLE',
      });
    }
  });
});
