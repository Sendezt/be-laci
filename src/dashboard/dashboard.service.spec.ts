/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { DashboardService } from './dashboard.service';

describe('DashboardService', () => {
  let service: DashboardService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      products: { count: jest.fn(), findMany: jest.fn() },
      categories: { count: jest.fn() },
      $transaction: jest.fn(async (queries) => Promise.all(queries)),
    };
    service = new DashboardService(prisma);
  });

  it('returns all counts and the minimum active variant price for recent products', async () => {
    prisma.products.count
      .mockResolvedValueOnce(8)
      .mockResolvedValueOnce(6)
      .mockResolvedValueOnce(2);
    prisma.categories.count.mockResolvedValue(3);
    const createdAt = new Date('2026-12-28T00:00:00.000Z');
    const productRows = [
      {
        id: 'p1',
        name: 'Beras',
        image_url: 'img',
        is_active: false,
        created_at: createdAt,
        categories: { id: 'c1', name: 'Pokok' },
        base_unit: { id: 'u1', code: 'KG', name: 'Kilogram' },
        variants: [
          { selling_price: 74500, is_active: true },
          { selling_price: 76000, is_active: true },
          { selling_price: 20000, is_active: false },
        ],
      },
      {
        id: 'p2',
        name: 'Teh',
        image_url: null,
        is_active: true,
        created_at: createdAt,
        categories: { id: 'c2', name: 'Minuman' },
        base_unit: { id: 'u2', code: 'PCS', name: 'Buah' },
        variants: [],
      },
    ];
    prisma.products.findMany.mockImplementation(
      (query: { include: { variants: { where: { is_active: boolean } } } }) =>
        Promise.resolve(
          productRows.map((product) => ({
            ...product,
            variants: product.variants.filter(
              (variant) =>
                variant.is_active === query.include.variants.where.is_active,
            ),
          })),
        ),
    );

    await expect(service.getSummary()).resolves.toEqual({
      summary: {
        total_products: 8,
        active_products: 6,
        inactive_products: 2,
        total_categories: 3,
      },
      latest_products: [
        {
          id: 'p1',
          name: 'Beras',
          image_url: 'img',
          category: { id: 'c1', name: 'Pokok' },
          base_unit: { id: 'u1', code: 'KG', name: 'Kilogram' },
          public_price: 74500,
          is_active: false,
          created_at: createdAt,
        },
        {
          id: 'p2',
          name: 'Teh',
          image_url: null,
          category: { id: 'c2', name: 'Minuman' },
          base_unit: { id: 'u2', code: 'PCS', name: 'Buah' },
          public_price: null,
          is_active: true,
          created_at: createdAt,
        },
      ],
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('uses count queries and requests five products ordered by created_at and id descending with required relations', async () => {
    prisma.products.count.mockResolvedValue(0);
    prisma.categories.count.mockResolvedValue(0);
    prisma.products.findMany.mockResolvedValue([]);

    await service.getSummary();

    expect(prisma.products.count).toHaveBeenNthCalledWith(1);
    expect(prisma.products.count).toHaveBeenNthCalledWith(2, {
      where: { is_active: true },
    });
    expect(prisma.products.count).toHaveBeenNthCalledWith(3, {
      where: { is_active: false },
    });
    expect(prisma.categories.count).toHaveBeenCalledWith();
    expect(prisma.products.findMany).toHaveBeenCalledWith({
      take: 5,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      include: {
        categories: { select: { id: true, name: true } },
        base_unit: { select: { id: true, code: true, name: true } },
        variants: {
          where: { is_active: true },
          select: { selling_price: true },
        },
      },
    });
    await expect(service.getSummary()).resolves.toMatchObject({
      summary: {
        total_products: 0,
        active_products: 0,
        inactive_products: 0,
        total_categories: 0,
      },
      latest_products: [],
    });
  });

  it('propagates Prisma errors', async () => {
    const error = new Error('database unavailable');
    prisma.products.count.mockRejectedValue(error);
    await expect(service.getSummary()).rejects.toBe(error);
  });
});
