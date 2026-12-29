import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const latestProductInclude = {
  categories: { select: { id: true, name: true } },
  base_unit: { select: { id: true, code: true, name: true } },
  variants: {
    where: { is_active: true },
    select: { selling_price: true },
  },
} satisfies Prisma.productsInclude;

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary() {
    const [
      totalProducts,
      activeProducts,
      inactiveProducts,
      totalCategories,
      products,
    ] = await this.prisma.$transaction([
      this.prisma.products.count(),
      this.prisma.products.count({ where: { is_active: true } }),
      this.prisma.products.count({ where: { is_active: false } }),
      this.prisma.categories.count(),
      this.prisma.products.findMany({
        take: 5,
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        include: latestProductInclude,
      }),
    ]);

    return {
      summary: {
        total_products: totalProducts,
        active_products: activeProducts,
        inactive_products: inactiveProducts,
        total_categories: totalCategories,
      },
      latest_products: products.map(({ variants, ...product }) => ({
        id: product.id,
        name: product.name,
        image_url: product.image_url,
        category: product.categories,
        base_unit: product.base_unit,
        public_price:
          variants.length > 0
            ? Math.min(...variants.map((variant) => variant.selling_price))
            : null,
        is_active: product.is_active,
        created_at: product.created_at,
      })),
    };
  }
}
