import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PassportModule } from '@nestjs/passport';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { App } from 'supertest/types';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { PrismaService } from '../prisma/prisma.service';

process.env.JWT_SECRET ??= 'dashboard-authorization-test-secret';

describe('DashboardController authorization', () => {
  const jwtSecret: string =
    process.env.JWT_SECRET ?? 'dashboard-authorization-test-secret';
  const responseBody = {
    summary: {
      total_products: 8,
      active_products: 6,
      inactive_products: 2,
      total_categories: 3,
    },
    latest_products: [],
  };

  let app: INestApplication<App>;
  let prisma: {
    revoked_tokens: { findUnique: jest.Mock };
    users: { findUnique: jest.Mock };
  };
  let dashboard: { getSummary: jest.Mock };
  let role: string;

  beforeAll(async () => {
    role = 'admin';
    prisma = {
      revoked_tokens: { findUnique: jest.fn().mockResolvedValue(null) },
      users: {
        findUnique: jest
          .fn()
          .mockImplementation(({ where }: { where: { id: string } }) => ({
            id: where.id,
            email: 'dashboard-test@example.com',
            role,
          })),
      },
    };
    dashboard = { getSummary: jest.fn().mockResolvedValue(responseBody) };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [PassportModule],
      controllers: [DashboardController],
      providers: [
        JwtStrategy,
        JwtAuthGuard,
        RolesGuard,
        { provide: PrismaService, useValue: prisma },
        { provide: DashboardService, useValue: dashboard },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    role = 'admin';
    dashboard.getSummary.mockClear();
    prisma.revoked_tokens.findUnique.mockClear();
    prisma.users.findUnique.mockClear();
  });

  function signedToken(tokenRole: string) {
    return sign(
      {
        sub: 'user-1',
        email: 'dashboard-test@example.com',
        role: tokenRole,
        jti: `dashboard-test-${tokenRole}`,
      },
      jwtSecret,
    );
  }

  it('returns 401 when no JWT is provided', async () => {
    await request(app.getHttpServer())
      .get('/api/dashboard/summary')
      .expect(401);

    expect(dashboard.getSummary).not.toHaveBeenCalled();
  });

  it('returns 403 when a valid JWT resolves to a non-admin user', async () => {
    role = 'operator';
    const token = signedToken('operator');

    await request(app.getHttpServer())
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    expect(prisma.users.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { id: true, email: true, role: true },
    });
    expect(dashboard.getSummary).not.toHaveBeenCalled();
  });

  it('returns 200 and the dashboard response for a valid admin JWT', async () => {
    role = 'admin';
    const token = signedToken('admin');

    await request(app.getHttpServer())
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect(responseBody);

    expect(prisma.users.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { id: true, email: true, role: true },
    });
    expect(dashboard.getSummary).toHaveBeenCalledTimes(1);
  });
});
