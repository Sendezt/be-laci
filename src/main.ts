import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { RequestMethod, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { performance } from 'node:perf_hooks';
import { requestContextMiddleware } from './common/instrumentation/request-context.middleware';
import {
  instanceStartedAt,
  logStructured,
  startupMetrics,
} from './common/instrumentation/structured-logger';

async function bootstrap() {
  const startupStartedAt = performance.now();
  const nestCreateStartedAt = performance.now();
  const app = await NestFactory.create(AppModule);
  startupMetrics.nestCreateDurationMs = Number(
    (performance.now() - nestCreateStartedAt).toFixed(2),
  );

  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  // Prefix untuk semua API
  app.setGlobalPrefix('api', {
    exclude: [
      {
        path: '/',
        method: RequestMethod.GET,
      },
    ],
  });

  // Mengizinkan request dari Next.js
  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(',') ?? true,
    credentials: true,
  });

  app.use(requestContextMiddleware);

  const initializationStartedAt = performance.now();
  await app.init();
  startupMetrics.nestInitializationDurationMs = Number(
    (performance.now() - initializationStartedAt).toFixed(2),
  );

  await app.listen(process.env.PORT ?? 3001);
  logStructured('application_startup_complete', {
    nestFactoryCreateDurationMs: startupMetrics.nestCreateDurationMs,
    prismaConnectDurationMs: startupMetrics.prismaConnectDurationMs,
    nestInitializationDurationMs: startupMetrics.nestInitializationDurationMs,
    totalStartupDurationMs: Number(
      (performance.now() - startupStartedAt).toFixed(2),
    ),
    millisecondsSinceInstanceStart: Number(
      (performance.now() - instanceStartedAt).toFixed(2),
    ),
    status: 'success',
  });
}

bootstrap().catch((error: unknown) => {
  logStructured('application_startup_failed', {
    totalStartupDurationMs: Number(
      (performance.now() - instanceStartedAt).toFixed(2),
    ),
    status: 'error',
    ...(typeof error === 'object' && error !== null && 'name' in error
      ? { errorType: String((error as { name: unknown }).name) }
      : { errorType: 'Error' }),
  });
  throw error;
});
