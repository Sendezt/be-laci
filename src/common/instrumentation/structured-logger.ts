import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';

export interface RequestTelemetry {
  requestId: string;
  method: string;
  startedAt: number;
  instanceRequestNumber: number;
  prismaQueryCount: number;
  authStartedAt?: number;
  jwtVerificationDurationMs?: number;
  revokedTokenLookupDurationMs?: number;
  userLookupDurationMs?: number;
}

export const instanceId = randomUUID();
export const instanceStartedAt = performance.now();
export const requestTelemetry = new AsyncLocalStorage<RequestTelemetry>();

export const startupMetrics: {
  prismaConnectDurationMs?: number;
  nestCreateDurationMs?: number;
  nestInitializationDurationMs?: number;
} = {};

export function logStructured(
  event: string,
  fields: Record<string, unknown> = {},
) {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      event,
      instanceId,
      ...fields,
    }),
  );
}

export function safeErrorFields(error: unknown): Record<string, unknown> {
  if (typeof error !== 'object' || error === null) {
    return { errorType: typeof error };
  }

  const candidate = error as {
    name?: unknown;
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
  };
  const fields: Record<string, unknown> = {
    errorType: typeof candidate.name === 'string' ? candidate.name : 'Error',
  };
  if (
    typeof candidate.code === 'string' &&
    /^[A-Z0-9_]{1,32}$/.test(candidate.code)
  ) {
    fields.errorCode = candidate.code;
  }
  const status = candidate.statusCode ?? candidate.status;
  if (typeof status === 'number' && Number.isFinite(status))
    fields.errorStatus = status;
  return fields;
}
