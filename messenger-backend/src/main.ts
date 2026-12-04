import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import { ConfigService } from '@nestjs/config';
import { CsrfService } from './common/csrf/csrf.service';

async function bootstrap(): Promise<void> {
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined;
  try {
    app = await NestFactory.create(AppModule, { abortOnError: false });
    const config = app.get(ConfigService);
    configureApp(
      app,
      config.getOrThrow<string>('FRONTEND_ORIGIN'),
      app.get(CsrfService).protection,
    );
    await app.listen(
      config.getOrThrow<number>('PORT'),
      config.getOrThrow<string>('HOST'),
    );
  } catch {
    await app?.close().catch(() => undefined);
    console.error(
      'Application startup failed. Check local configuration and service availability.',
    );
    process.exitCode = 1;
  }
}
void bootstrap();
