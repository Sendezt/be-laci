import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { randomUUID } from 'crypto';
import { create } from 'domain';

export interface SafeUser {
  id: string;
  email: string;
  role: string;
}

export interface RevocableJwtPayload {
  jti?: string;
  exp?: number;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async validateUser(email: string, password: string): Promise<SafeUser> {
    const user = await this.prisma.users.findUnique({ where: { email } });

    if (!user) throw new UnauthorizedException('Credentials tidak valid');

    const match = await bcrypt.compare(password, user.password);
    if (!match) throw new UnauthorizedException('Credentials tidak valid');

    return { id: user.id, email: user.email, role: user.role };
  }

  async login(dto: LoginDto) {
    const user = await this.validateUser(dto.email, dto.password);
    const token = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role,
      jti: randomUUID(),
    });
    return { user, token };
  }

  async revokeToken(token: string): Promise<void> {
    const payload = await this.jwt
      .verifyAsync<RevocableJwtPayload>(token)
      .catch(() => null);

    if (!payload?.jti || !payload.exp) {
      return;
    }

    await this.prisma.revoked_tokens.upsert({
      where: { jti: payload.jti },
      update: {},
      create: {
        jti: payload.jti,
        expires_at: new Date(payload.exp * 1000),
      },
    });
  }
}
