import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { performance } from 'node:perf_hooks';
import { requestTelemetry } from '../../common/instrumentation/structured-logger';
import 'dotenv/config';

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  jti: string;
}

const COOKIE_NAME = process.env.COOKIES_NAME ?? 'access_token';

const cookiesExtractor = (req: Request): string | null => {
  return req?.cookies?.[COOKIE_NAME] ?? null;
};

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not defined in environment variables');
  }
  return secret;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        cookiesExtractor,
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(),
    });
  }

  async validate(payload: JwtPayload) {
    const telemetry = requestTelemetry.getStore();
    if (telemetry?.authStartedAt !== undefined) {
      telemetry.jwtVerificationDurationMs = Number(
        (performance.now() - telemetry.authStartedAt).toFixed(2),
      );
    }

    if (!payload.jti) {
      throw new UnauthorizedException('Token tidak valid');
    }

    const revokedLookupStartedAt = performance.now();
    let revokedToken;
    try {
      revokedToken = await this.prisma.revoked_tokens.findUnique({
        where: { jti: payload.jti },
      });
    } finally {
      if (telemetry) {
        telemetry.revokedTokenLookupDurationMs = Number(
          (performance.now() - revokedLookupStartedAt).toFixed(2),
        );
      }
    }

    if (revokedToken) {
      throw new UnauthorizedException(
        'Token sudah tidak berlaku. Silakan login kembali',
      );
    }

    const userLookupStartedAt = performance.now();
    let user;
    try {
      user = await this.prisma.users.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          role: true,
        },
      });
    } finally {
      if (telemetry) {
        telemetry.userLookupDurationMs = Number(
          (performance.now() - userLookupStartedAt).toFixed(2),
        );
      }
    }

    if (!user) {
      throw new UnauthorizedException('Pengguna tidak ditemukan');
    }

    return user;
  }
}
