import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response, RequestHandler } from 'express';
import { doubleCsrf } from 'csrf-csrf';
import { AUTH_COOKIE_NAME } from '../../auth/auth-cookie';

@Injectable()
export class CsrfService {
  private readonly csrf: ReturnType<typeof doubleCsrf>;
  readonly protection: RequestHandler;

  constructor(config: ConfigService) {
    this.csrf = doubleCsrf({
      getSecret: () => config.getOrThrow<string>('CSRF_SECRET'),
      getSessionIdentifier: (
        req: Request & { cookies?: Record<string, string> },
      ) => {
        const cookies = req.cookies as unknown as
          | Record<string, string>
          | undefined;
        const sessionToken = cookies?.[AUTH_COOKIE_NAME];
        return typeof sessionToken === 'string' ? sessionToken : 'anonymous';
      },
      cookieName: 'swifttalk_csrf',
      cookieOptions: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.getOrThrow<boolean>('AUTH_COOKIE_SECURE'),
        path: '/',
      },
      getCsrfTokenFromRequest: (req) => req.headers['x-csrf-token'],
    });
    this.protection = (req, res, next) => {
      this.csrf.doubleCsrfProtection(req, res, (error?: unknown) => {
        if (!error) return next();
        if ((error as { code?: string }).code === 'EBADCSRFTOKEN') {
          return res.status(403).json({
            statusCode: 403,
            code: 'FORBIDDEN',
            message: 'Invalid CSRF token',
            path: req.path,
            timestamp: new Date().toISOString(),
          });
        }
        next(error);
      });
    };
  }

  issue(request: Request, response: Response): { csrfToken: string } {
    return {
      csrfToken: this.csrf.generateCsrfToken(request, response, {
        overwrite: true,
      }),
    };
  }
}
