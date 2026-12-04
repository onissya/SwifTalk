import { parse } from 'cookie';
import * as jwt from 'jsonwebtoken';
import { AUTH_COOKIE_NAME } from '../auth/auth-cookie';

export class SocketAuthenticationError extends Error {
  readonly code = 'UNAUTHORIZED';

  constructor() {
    super('Unauthorized');
    this.name = 'SocketAuthenticationError';
  }
}

export type SocketSession = { userId: number; expiresAtMs: number };

export function authenticateSocketHandshake(
  cookieHeader: string | undefined,
  origin: string | undefined,
  jwtSecret: string,
  frontendOrigin: string,
): SocketSession {
  if (!origin || origin !== frontendOrigin) {
    throw new SocketAuthenticationError();
  }

  let token: string | undefined;
  try {
    token = parse(cookieHeader ?? '')[AUTH_COOKIE_NAME];
  } catch {
    throw new SocketAuthenticationError();
  }
  if (!token) throw new SocketAuthenticationError();

  try {
    const payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    if (
      typeof payload === 'string' ||
      !Number.isSafeInteger(payload.sub) ||
      Number(payload.sub) < 1 ||
      !Number.isSafeInteger(payload.exp)
    ) {
      throw new SocketAuthenticationError();
    }
    return {
      userId: Number(payload.sub),
      expiresAtMs: Number(payload.exp) * 1000,
    };
  } catch {
    throw new SocketAuthenticationError();
  }
}
