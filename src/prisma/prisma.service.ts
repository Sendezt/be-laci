import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { performance } from 'node:perf_hooks';
import {
  logStructured,
  requestTelemetry,
  safeErrorFields,
  startupMetrics,
} from '../common/instrumentation/structured-logger';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const adapter = new PrismaPg(
      {
        connectionString: process.env.DATABASE_URL,
      },
      {
        onConnectionError: (error) => {
          logStructured('prisma_connection_error', {
            requestId: requestTelemetry.getStore()?.requestId,
            ...safeErrorFields(error),
          });
        },
        onPoolError: (error) => {
          logStructured('prisma_pool_error', {
            requestId: requestTelemetry.getStore()?.requestId,
            ...safeErrorFields(error),
          });
        },
      },
    );
    super({ adapter });

    return this.$extends({
      query: {
        $allOperations: async ({ model, operation, args, query }) => {
          const startedAt = performance.now();
          const telemetry = requestTelemetry.getStore();
          if (telemetry) telemetry.prismaQueryCount += 1;

          try {
            const result = await query(args);
            logStructured('prisma_query', {
              requestId: telemetry?.requestId,
              model: model ?? 'raw',
              operation,
              durationMs: Number((performance.now() - startedAt).toFixed(2)),
              status: 'success',
            });
            return result;
          } catch (error) {
            logStructured('prisma_query', {
              requestId: telemetry?.requestId,
              model: model ?? 'raw',
              operation,
              durationMs: Number((performance.now() - startedAt).toFixed(2)),
              status: 'error',
              ...safeErrorFields(error),
            });
            throw error;
          }
        },
      },
    }) as this;
  }

  async onModuleInit() {
    const startedAt = performance.now();
    try {
      await this.$connect();
      startupMetrics.prismaConnectDurationMs = Number(
        (performance.now() - startedAt).toFixed(2),
      );
      logStructured('prisma_connect', {
        durationMs: startupMetrics.prismaConnectDurationMs,
        status: 'success',
      });
    } catch (error) {
      startupMetrics.prismaConnectDurationMs = Number(
        (performance.now() - startedAt).toFixed(2),
      );
      logStructured('prisma_connect', {
        durationMs: startupMetrics.prismaConnectDurationMs,
        status: 'error',
        ...safeErrorFields(error),
      });
      throw error;
    }
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
