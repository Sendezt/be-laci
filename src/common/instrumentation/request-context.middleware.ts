import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { NextFunction, Request, Response } from 'express';
import {
  instanceStartedAt,
  logStructured,
  requestTelemetry,
  type RequestTelemetry,
} from './structured-logger';

let firstRequestSeen = false;
let instanceRequestNumber = 0;

export function requestContextMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  instanceRequestNumber += 1;
  const context: RequestTelemetry = {
    requestId: randomUUID(),
    method: request.method,
    startedAt: performance.now(),
    instanceRequestNumber,
    prismaQueryCount: 0,
  };

  const isFirstRequest = !firstRequestSeen;
  if (isFirstRequest) {
    firstRequestSeen = true;
    logStructured('instance_first_request', {
      requestId: context.requestId,
      method: context.method,
      instanceRequestNumber: context.instanceRequestNumber,
      millisecondsSinceInstanceStart: Number(
        (context.startedAt - instanceStartedAt).toFixed(2),
      ),
    });
  }

  requestTelemetry.run(context, () => {
    let requestLogged = false;
    const logRequest = (responseComplete: boolean) => {
      if (requestLogged) return;
      requestLogged = true;
      const routePath = request.route?.path;
      const normalizedRoute =
        typeof routePath === 'string'
          ? `${request.baseUrl ?? ''}${routePath}` || '/'
          : 'unmatched';

      logStructured('http_request', {
        requestId: context.requestId,
        instanceRequestNumber: context.instanceRequestNumber,
        instanceRequestPhase: isFirstRequest ? 'first' : 'warm',
        method: request.method,
        route: normalizedRoute,
        statusCode: response.statusCode,
        durationMs: Number((performance.now() - context.startedAt).toFixed(2)),
        prismaQueryCount: context.prismaQueryCount,
        responseComplete,
      });
    };

    response.once('finish', () => logRequest(true));
    response.once('close', () => logRequest(false));
    next();
  });
}
