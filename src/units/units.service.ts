import {
  ConflictException,
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUnitDto } from './dto/create-unit.dto';
import { QueryUnitDto } from './dto/query-unit.dto';
import { UpdateUnitDto } from './dto/update-unit.dto';

@Injectable()
export class UnitsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: QueryUnitDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.unitsWhereInput = {
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.is_active !== undefined ? { is_active: query.is_active } : {}),
    };

    const [data, total] = await this.prisma.$transaction([
      this.prisma.units.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { name: 'asc' },
      }),
      this.prisma.units.count({ where }),
    ]);

    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(id: string) {
    const unit = await this.prisma.units.findUnique({ where: { id } });
    if (!unit) throw new NotFoundException('Satuan tidak ditemukan');
    return unit;
  }

  async create(dto: CreateUnitDto) {
    try {
      return await this.prisma.units.create({
        data: { code: dto.code.trim().toUpperCase(), name: dto.name.trim() },
      });
    } catch (error) {
      this.throwIfUniqueConflict(error);
      throw error;
    }
  }

  async update(id: string, dto: UpdateUnitDto) {
    await this.findOne(id);
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException('Nama satuan wajib diisi');

    try {
      return await this.prisma.units.update({ where: { id }, data: { name } });
    } catch (error) {
      this.throwIfUniqueConflict(error);
      if (this.isPrismaCode(error, 'P2025')) {
        throw new NotFoundException('Satuan tidak ditemukan');
      }
      throw error;
    }
  }

  async updateStatus(id: string, isActive: boolean) {
    await this.findOne(id);
    try {
      // Idempotent status changes return the current row and never delete it.
      return await this.prisma.units.update({
        where: { id },
        data: { is_active: isActive },
      });
    } catch (error) {
      if (this.isPrismaCode(error, 'P2025')) {
        throw new NotFoundException('Satuan tidak ditemukan');
      }
      throw error;
    }
  }

  private throwIfUniqueConflict(error: unknown): void {
    if (this.isPrismaCode(error, 'P2002')) {
      throw new ConflictException('Code atau nama satuan sudah digunakan');
    }
  }

  private isPrismaCode(error: unknown, code: string): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === code
    );
  }
}
