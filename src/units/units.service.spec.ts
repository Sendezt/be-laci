import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UnitsService } from './units.service';

type PrismaMock = {
  units: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    count: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
  };
  $transaction: jest.Mock;
};

describe('UnitsService', () => {
  let service: UnitsService;
  let prisma: PrismaMock;

  beforeEach(() => {
    prisma = {
      units: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn((operations) => Promise.all(operations)),
    };
    service = new UnitsService(prisma as unknown as PrismaService);
  });

  it('creates a unit with a trimmed uppercase code and trimmed name', async () => {
    prisma.units.create.mockResolvedValue({
      id: 'id',
      code: 'PCS',
      name: 'Buah',
    });
    await expect(
      service.create({ code: ' pcs ', name: ' Buah ' }),
    ).resolves.toMatchObject({ code: 'PCS', name: 'Buah' });
    expect(prisma.units.create).toHaveBeenCalledWith({
      data: { code: 'PCS', name: 'Buah' },
    });
  });

  it.each(['code', 'name'])('maps duplicate %s to conflict', async () => {
    prisma.units.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(
      service.create({ code: 'PCS', name: 'Buah' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('lists all statuses by default with pagination and name order', async () => {
    prisma.units.findMany.mockResolvedValue([]);
    prisma.units.count.mockResolvedValue(41);
    const result = await service.findAll({ page: 2, limit: 20 });
    expect(result.meta).toEqual({
      page: 2,
      limit: 20,
      total: 41,
      totalPages: 3,
    });
    expect(prisma.units.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 20,
        take: 20,
        orderBy: { name: 'asc' },
        where: {},
      }),
    );
  });

  it('searches code and name and applies an explicit status filter', async () => {
    prisma.units.findMany.mockResolvedValue([]);
    prisma.units.count.mockResolvedValue(0);
    await service.findAll({
      page: 1,
      limit: 20,
      search: 'pc',
      is_active: false,
    });
    expect(prisma.units.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { code: { contains: 'pc', mode: 'insensitive' } },
            { name: { contains: 'pc', mode: 'insensitive' } },
          ],
          is_active: false,
        },
      }),
    );
  });

  it('reads a unit and returns 404 when missing', async () => {
    prisma.units.findUnique.mockResolvedValue({ id: 'id' });
    await expect(service.findOne('id')).resolves.toEqual({ id: 'id' });
    prisma.units.findUnique.mockResolvedValue(null);
    await expect(service.findOne('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('updates only name and maps duplicate names to conflict', async () => {
    prisma.units.findUnique.mockResolvedValue({ id: 'id' });
    prisma.units.update.mockResolvedValue({ id: 'id', name: 'Pieces' });
    await service.update('id', { name: ' Pieces ' });
    expect(prisma.units.update).toHaveBeenCalledWith({
      where: { id: 'id' },
      data: { name: 'Pieces' },
    });
    prisma.units.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(
      service.update('id', { name: 'Pieces' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('updates status without deleting the row and is idempotent', async () => {
    prisma.units.findUnique.mockResolvedValue({ id: 'id', is_active: true });
    prisma.units.update.mockResolvedValue({ id: 'id', is_active: false });
    await service.updateStatus('id', false);
    await service.updateStatus('id', false);
    expect(prisma.units.update).toHaveBeenCalledTimes(2);
    expect(prisma.units).not.toHaveProperty('delete');
  });

  it('returns 404 on update when the unit does not exist', async () => {
    prisma.units.findUnique.mockResolvedValue(null);
    await expect(service.updateStatus('missing', false)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
