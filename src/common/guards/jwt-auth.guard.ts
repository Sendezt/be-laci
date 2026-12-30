import { Injectable, type ExecutionContext } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { performance } from 'node:perf_hooks';
import {
  logStructured,
  requestTelemetry,
} from '../instrumentation/structured-logger';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const telemetry = requestTelemetry.getStore();
    const startedAt = performance.now();
    if (telemetry) telemetry.authStartedAt = startedAt;

    try {
      return (await super.canActivate(context)) as boolean;
    } finally {
      const finishedAt = performance.now();
      const totalAuthenticationDurationMs = Number(
        (finishedAt - startedAt).toFixed(2),
      );
      if (telemetry) {
        telemetry.jwtVerificationDurationMs ??= totalAuthenticationDurationMs;
      }
      logStructured('authentication_complete', {
        requestId: telemetry?.requestId,
        jwtVerificationDurationMs: telemetry?.jwtVerificationDurationMs,
        revokedTokenLookupDurationMs: telemetry?.revokedTokenLookupDurationMs,
        userLookupDurationMs: telemetry?.userLookupDurationMs,
        totalAuthenticationDurationMs,
      });
    }
  }
}
