import * as jwt from 'jsonwebtoken';
import { authenticateSocketHandshake } from './socket-auth';

const secret = 'phase-four-test-secret';
const origin = 'http://localhost:3000';

function token(payload: object = { sub: 42 }, options?: jwt.SignOptions) {
  return jwt.sign(payload, secret, { expiresIn: '1h', ...options });
}

describe('authenticateSocketHandshake', () => {
  it('accepts a valid session cookie from the exact frontend origin', () => {
    const session = token();
    const result = authenticateSocketHandshake(
      `other=value; swifttalk_session=${session}`,
      origin,
      secret,
      origin,
    );
    expect(result.userId).toBe(42);
    expect(result.expiresAtMs).toBeGreaterThan(Date.now());
  });

  it.each([
    ['missing_cookie', undefined, origin],
    ['malformed_cookie', 'swifttalk_session=%', origin],
    [
      'invalid_signature',
      `swifttalk_session=${jwt.sign({ sub: 42, exp: Math.floor(Date.now() / 1000) + 3600 }, 'wrong-secret')}`,
      origin,
    ],
    [
      'expired_token',
      `swifttalk_session=${jwt.sign({ sub: 42, exp: 1 }, secret)}`,
      origin,
    ],
    ['missing_origin', `swifttalk_session=${token()}`, undefined],
    [
      'untrusted_origin',
      `swifttalk_session=${token()}`,
      'https://evil.example',
    ],
    [
      'missing_exp',
      `swifttalk_session=${jwt.sign({ sub: 42 }, secret, { noTimestamp: true })}`,
      origin,
    ],
    ['invalid_subject', `swifttalk_session=${token({ sub: '42' })}`, origin],
    [
      'unsupported_algorithm',
      `swifttalk_session=${token({ sub: 42 }, { algorithm: 'HS512' })}`,
      origin,
    ],
  ])('rejects_%s', (_name, cookieHeader, requestOrigin) => {
    try {
      authenticateSocketHandshake(cookieHeader, requestOrigin, secret, origin);
      throw new Error('Expected socket auth to fail');
    } catch (error) {
      expect(error).toMatchObject({
        code: 'UNAUTHORIZED',
        message: 'Unauthorized',
      });
      expect((error as Error).message).not.toContain(
        cookieHeader ?? 'undefined',
      );
    }
  });
});
