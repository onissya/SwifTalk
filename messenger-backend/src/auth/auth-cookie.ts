import { Response } from 'express';

export const AUTH_COOKIE_NAME = 'swifttalk_session';
const cookieOptions = (secure: boolean) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure,
  path: '/',
  maxAge: 60 * 60 * 1000,
});

export function setAuthCookie(
  response: Response,
  token: string,
  secure: boolean,
) {
  response.cookie(AUTH_COOKIE_NAME, token, cookieOptions(secure));
}

export function clearAuthCookie(response: Response, secure: boolean) {
  response.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
  });
}
