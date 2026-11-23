import { INestApplication, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { ApiExceptionFilter } from './common/filters/api-exception.filter';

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

export function configureApp(
  app: INestApplication,
  frontendOrigin: string,
): void {
  validatedFrontendOrigin = frontendOrigin;
  app.use(helmet());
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
    origin: allowConfiguredOrigin(frontendOrigin),
  });
}
