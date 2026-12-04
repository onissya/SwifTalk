import { INestApplication, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { ApiExceptionFilter } from './common/filters/api-exception.filter';
import cookieParser from 'cookie-parser';
import { Request, Response, NextFunction } from 'express';
import { RequestHandler } from 'express';
import { IncomingMessage } from 'node:http';

type OriginCallback = (error: Error | null, allow?: boolean) => void;

let validatedFrontendOrigin: string | undefined;

export function allowConfiguredOrigin(
  frontendOrigin: string,
): (origin: string | undefined, callback: OriginCallback) => void {
  return (origin, callback) =>
    callback(null, !origin || origin === frontendOrigin);
}

export function allowValidatedFrontendOrigin(
  origin: string | undefined,
  callback: OriginCallback,
): void {
  callback(null, !origin || origin === validatedFrontendOrigin);
}

export function allowValidatedSocketOrigin(
  request: IncomingMessage,
  callback: (error: string | null | undefined, allowed: boolean) => void,
): void {
  const origin = request.headers.origin;
  callback(null, Boolean(origin && origin === validatedFrontendOrigin));
}

export function configureApp(
  app: INestApplication,
  frontendOrigin: string,
  csrfProtection: RequestHandler,
): void {
  validatedFrontendOrigin = frontendOrigin;
  app.use(helmet());
  app.use(cookieParser());
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.headers.origin &&
      req.headers.origin !== frontendOrigin
    ) {
      return res.status(403).json({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Forbidden',
        path: req.path,
        timestamp: new Date().toISOString(),
      });
    }
    next();
  });
  app.use(csrfProtection);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableCors({
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    origin: allowConfiguredOrigin(frontendOrigin),
  });
}
