import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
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
    if (!payload.jti) {
      throw new UnauthorizedException('Token tidak valid');
    }

    const revokedToken = await this.prisma.revoked_tokens.findUnique({
      where: { jti: payload.jti },
    });

    if (revokedToken) {
      throw new UnauthorizedException(
        'Token sudah tidak berlaku. Silakan login kembali',
      );
    }

    const user = await this.prisma.users.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        role: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('Pengguna tidak ditemukan');
    }

    return user;
  }
}
