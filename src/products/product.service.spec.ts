/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await */
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ProductService } from './product.service';

describe('ProductService variants', () => {
  let service: ProductService;
  let prisma: any;
  let storage: any;

  beforeEach(() => {
    prisma = {
      products: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      product_variants: {
        count: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      categories: { findUnique: jest.fn() },
      units: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
      $transaction: jest.fn(async (input) =>
        Array.isArray(input) ? Promise.all(input) : input(prisma),
      ),
      $queryRaw: jest.fn(),
    };
    storage = {
      uploadProductImage: jest.fn(),
      extractPathFromUrl: jest.fn(),
      deleteByPath: jest.fn(),
    };
    service = new ProductService(prisma, storage);
  });

  it('public list filters to active products and active variants', async () => {
    prisma.products.findMany.mockResolvedValue([]);
    prisma.products.count.mockResolvedValue(0);
    await service.findAllPublic({ page: 1, limit: 20 });
    const args = prisma.products.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ is_active: true });
    expect(args.include.variants.where).toEqual({ is_active: true });
  });

  it('admin summary counts all products independently of list filters', async () => {
    prisma.products.findMany.mockResolvedValue([{ id: 'active-1' }]);
    prisma.products.count.mockImplementation(
      (args?: { where?: { is_active?: boolean } }) =>
        Promise.resolve(
          args?.where && Object.keys(args.where).length > 1
            ? 1
            : args?.where?.is_active === true
              ? 20
              : args?.where?.is_active === false
                ? 5
                : 25,
        ),
    );

    const result = await service.findAllAdmin({
      page: 2,
      limit: 1,
      search: 'Indomie',
      category_id: 'category-id',
      is_active: true,
    });

    expect(result).toEqual({
      data: [{ id: 'active-1' }],
      meta: { page: 2, limit: 1, total: 1, totalPages: 1 },
      summary: {
        total_products: 25,
        active_products: 20,
        inactive_products: 5,
      },
    });
    expect(prisma.products.count).toHaveBeenCalledWith({
      where: {
        is_active: true,
        category_id: 'category-id',
        name: { contains: 'Indomie', mode: 'insensitive' },
      },
    });
    expect(prisma.products.count).toHaveBeenCalledWith();
    expect(prisma.products.count).toHaveBeenCalledWith({
      where: { is_active: true },
    });
  });

  it('does not add admin summary to public product list', async () => {
    prisma.products.findMany.mockResolvedValue([]);
    prisma.products.count.mockResolvedValue(0);
    const result = await service.findAllPublic({ page: 1, limit: 20 });
    expect(result).toEqual({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    expect(prisma.products.count).toHaveBeenCalledTimes(1);
  });

  it('public detail returns 404 for inactive or missing product', async () => {
    prisma.products.findFirst.mockResolvedValue(null);
    await expect(service.findOnePublic('p')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.products.findFirst.mock.calls[0][0].where).toEqual({
      id: 'p',
      is_active: true,
    });
  });

  it('admin detail includes inactive variants', async () => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p', variants: [] });
    await service.findOneAdmin('p');
    expect(
      prisma.products.findUnique.mock.calls[0][0].include.variants.where,
    ).toBeUndefined();
  });

  it('creates product and nested variants in one Prisma transaction', async () => {
    prisma.categories.findUnique.mockResolvedValue({ id: 'c' });
    prisma.units.findFirst.mockResolvedValue({ id: 'u', is_active: true });
    prisma.units.count.mockResolvedValue(1);
    prisma.products.create.mockResolvedValue({ id: 'p' });
    await service.create({
      name: 'Permen',
      category_id: 'c',
      base_unit_id: 'u',
      variants: [
        { name: 'Eceran', unit_id: 'u', quantity: '2', selling_price: 500 },
      ],
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(
      prisma.products.create.mock.calls[0][0].data.variants.create,
    ).toHaveLength(1);
  });

  it('rejects missing category and inactive base or variant units', async () => {
    prisma.categories.findUnique.mockResolvedValue(null);
    prisma.units.findFirst.mockResolvedValue(null);
    const dto = {
      name: 'Permen',
      category_id: 'c',
      base_unit_id: 'u',
      variants: [
        { name: 'Eceran', unit_id: 'u', quantity: 1, selling_price: 1 },
      ],
    };
    await expect(service.create(dto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    prisma.categories.findUnique.mockResolvedValue({ id: 'c' });
    await expect(service.create(dto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('requires an active variant before activating a product', async () => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p' });
    prisma.product_variants.count.mockResolvedValue(0);
    await expect(service.updateStatus('p', true)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.products.update).not.toHaveBeenCalled();
  });

  it('keeps one active variant on an active product', async () => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p', is_active: true });
    prisma.product_variants.findFirst.mockResolvedValue({
      id: 'v',
      is_active: true,
    });
    prisma.product_variants.count.mockResolvedValue(1);
    await expect(
      service.updateVariantStatus('p', 'v', false),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.product_variants.update).not.toHaveBeenCalled();
  });

  it('creates a variant using exact Decimal text and returns its unit', async () => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p' });
    prisma.units.findMany.mockResolvedValue([{ id: 'u', is_active: true }]);
    prisma.product_variants.create.mockResolvedValue({ id: 'v', unit: { id: 'u' } });
    await service.createVariant('p', {
      name: ' Pack ', unit_id: 'u', quantity: '0.125', selling_price: 1000,
    });
    expect(prisma.product_variants.create.mock.calls[0][0].data).toMatchObject({
      product_id: 'p', name: 'Pack', quantity: expect.anything(),
    });
    expect(prisma.product_variants.create.mock.calls[0][0].data.quantity.toString()).toBe('0.125');
  });

  it('returns 404 when creating a variant for a missing product or unit', async () => {
    prisma.products.findUnique.mockResolvedValue(null);
    await expect(service.createVariant('p', {
      name: 'Pack', unit_id: 'u', quantity: '1', selling_price: 100,
    })).rejects.toBeInstanceOf(NotFoundException);
    prisma.products.findUnique.mockResolvedValue({ id: 'p' });
    prisma.units.findMany.mockResolvedValue([]);
    await expect(service.createVariant('p', {
      name: 'Pack', unit_id: 'u', quantity: '1', selling_price: 100,
    })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects inactive units and duplicate variant names', async () => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p' });
    prisma.units.findMany.mockResolvedValue([{ id: 'u', is_active: false }]);
    const dto = { name: 'Pack', unit_id: 'u', quantity: '1', selling_price: 100 };
    await expect(service.createVariant('p', dto)).rejects.toBeInstanceOf(BadRequestException);
    prisma.units.findMany.mockResolvedValue([{ id: 'u', is_active: true }]);
    prisma.product_variants.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002', clientVersion: '7.9.1',
      }),
    );
    await expect(service.createVariant('p', dto)).rejects.toBeInstanceOf(ConflictException);
  });

  it.each(['0', '-1'])('rejects non-positive quantity %s', async (quantity) => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p' });
    await expect(service.createVariant('p', {
      name: 'Pack', unit_id: 'u', quantity, selling_price: 100,
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.units.findMany).not.toHaveBeenCalled();
  });

  it.each([0, -1])('rejects non-positive selling price %s', async (selling_price) => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p' });
    await expect(service.createVariant('p', {
      name: 'Pack', unit_id: 'u', quantity: '1', selling_price,
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.units.findMany).not.toHaveBeenCalled();
  });

  it('updates only a variant belonging to the URL product', async () => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p' });
    prisma.product_variants.findFirst.mockResolvedValue(null);
    await expect(service.updateVariant('p', 'other', { name: 'Renamed' }))
      .rejects.toBeInstanceOf(NotFoundException);
    prisma.product_variants.findFirst.mockResolvedValue({ id: 'v', product_id: 'p' });
    prisma.product_variants.update.mockResolvedValue({ id: 'v', name: 'Renamed' });
    await service.updateVariant('p', 'v', { name: ' Renamed ' });
    expect(prisma.product_variants.update.mock.calls[0][0].data.name).toBe('Renamed');
  });

  it('allows activation and deactivation when product remains valid', async () => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p', is_active: true });
    prisma.product_variants.findFirst.mockResolvedValue({ id: 'v', is_active: false });
    prisma.product_variants.update.mockResolvedValue({ id: 'v', is_active: true });
    await service.updateVariantStatus('p', 'v', true);
    expect(prisma.product_variants.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { is_active: true },
    }));
    prisma.product_variants.findFirst.mockResolvedValue({ id: 'v', is_active: true });
    prisma.product_variants.count.mockResolvedValue(2);
    await service.updateVariantStatus('p', 'v', false);
  });

  it('soft deletes product without deleting variants', async () => {
    prisma.products.findUnique.mockResolvedValue({ id: 'p' });
    prisma.products.update.mockResolvedValue({ id: 'p', is_active: false });
    await service.remove('p');
    expect(prisma.products.update).toHaveBeenCalledWith({
      where: { id: 'p' },
      data: { is_active: false },
    });
    expect(prisma.product_variants.update).not.toHaveBeenCalled();
  });

  it('does not delete old image before database replacement succeeds', async () => {
    prisma.products.findUnique.mockResolvedValue({
      id: 'p',
      image_url: 'old-url',
    });
    storage.uploadProductImage.mockResolvedValue({ publicUrl: 'new-url' });
    prisma.products.update.mockRejectedValue(new Error('database failed'));
    await expect(
      service.uploadImage('p', { buffer: Buffer.from('') } as any),
    ).rejects.toThrow('database failed');
    expect(storage.deleteByPath).not.toHaveBeenCalled();
  });
});
