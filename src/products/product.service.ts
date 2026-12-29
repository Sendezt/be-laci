import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../common/storage/storage.service';
import { CreateProductDto } from './dto/create-product.dto';
import { CreateProductVariantDto } from './dto/create-product-variant.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateProductVariantDto } from './dto/update-product-variant.dto';
import { ProductSortOption, QueryProductDto } from './dto/query-product.dto';
import { QueryProductAdminDto } from './dto/query-product-admin.dto';

const categorySelect = {
  id: true,
  name: true,
} satisfies Prisma.categoriesSelect;
const unitSelect = {
  id: true,
  code: true,
  name: true,
} satisfies Prisma.unitsSelect;
const variantInclude = {
  unit: { select: unitSelect },
} satisfies Prisma.product_variantsInclude;
const productInclude = {
  categories: { select: categorySelect },
  base_unit: { select: unitSelect },
  variants: { include: variantInclude },
} satisfies Prisma.productsInclude;

@Injectable()
export class ProductService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async findAllPublic(query: QueryProductDto) {
    return this.findAll(query, { is_active: true }, true);
  }

  async findOnePublic(id: string) {
    const product = await this.prisma.products.findFirst({
      where: { id, is_active: true },
      include: {
        categories: { select: categorySelect },
        base_unit: { select: unitSelect },
        variants: { where: { is_active: true }, include: variantInclude },
      },
    });
    if (!product) throw new NotFoundException('Produk tidak ditemukan');
    return product;
  }

  async findAllAdmin(query: QueryProductAdminDto) {
    return this.findAll(
      query,
      query.is_active === undefined ? {} : { is_active: query.is_active },
      false,
    );
  }

  async findOneAdmin(id: string) {
    const product = await this.prisma.products.findUnique({
      where: { id },
      include: productInclude,
    });
    if (!product) throw new NotFoundException('Produk tidak ditemukan');
    return product;
  }

  private async findAll(
    query: QueryProductDto,
    extraWhere: Prisma.productsWhereInput,
    publicOnly: boolean,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.productsWhereInput = {
      ...extraWhere,
      ...(query.category_id && { category_id: query.category_id }),
      ...(query.search && {
        name: { contains: query.search, mode: 'insensitive' },
      }),
    };
    const orderBy = this.resolveOrderBy(query.sort);
    const include = publicOnly
      ? {
          categories: { select: categorySelect },
          base_unit: { select: unitSelect },
          variants: { where: { is_active: true }, include: variantInclude },
        }
      : productInclude;
    const summaryQueries = publicOnly
      ? []
      : [
          this.prisma.products.count(),
          this.prisma.products.count({ where: { is_active: true } }),
        ];
    const withSummary = (data: unknown, total: number, counts: number[]) => ({
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      ...(publicOnly
        ? {}
        : {
            summary: {
              total_products: counts[0],
              active_products: counts[1],
              inactive_products: counts[0] - counts[1],
            },
          }),
    });

    if (query.sort === 'price_asc' || query.sort === 'price_desc') {
      const conditions: Prisma.Sql[] = [];
      if (extraWhere.is_active !== undefined)
        conditions.push(Prisma.sql`p.is_active = ${extraWhere.is_active}`);
      if (query.category_id)
        conditions.push(Prisma.sql`p.category_id = ${query.category_id}::uuid`);
      if (query.search)
        conditions.push(Prisma.sql`p.name ILIKE ${`%${query.search}%`}`);
      const whereSql = conditions.length
        ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
        : Prisma.empty;
      const direction =
        query.sort === 'price_asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
      const rows = await this.prisma.$queryRaw<
        Array<{ id: string }>
      >(Prisma.sql`
        SELECT p.id
        FROM products p
        LEFT JOIN (
          SELECT product_id, MIN(selling_price) AS active_min_price
          FROM product_variants WHERE is_active = TRUE GROUP BY product_id
        ) v ON v.product_id = p.id
        ${whereSql}
        ORDER BY v.active_min_price ${direction} NULLS LAST, p.name ASC, p.id ASC
        LIMIT ${limit} OFFSET ${(page - 1) * limit}
      `);
      const [products, total, ...counts] = await this.prisma.$transaction([
        this.prisma.products.findMany({
          where: { id: { in: rows.map((row) => row.id) } },
          include,
        }),
        this.prisma.products.count({ where }),
        ...summaryQueries,
      ]);
      const byId = new Map(products.map((product) => [product.id, product]));
      return withSummary(
        rows
          .map((row) => byId.get(row.id))
          .filter((product) => product !== undefined),
        total,
        counts,
      );
    }

    const [data, total, ...counts] = await this.prisma.$transaction([
      this.prisma.products.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy,
        include,
      }),
      this.prisma.products.count({ where }),
      ...summaryQueries,
    ]);
    return withSummary(data, total, counts);
  }

  private resolveOrderBy(
    sort: ProductSortOption | undefined,
  ): Prisma.productsOrderByWithRelationInput[] {
    switch (sort) {
      case 'newest':
        return [{ created_at: 'desc' }, { id: 'desc' }];
      case 'oldest':
        return [{ created_at: 'asc' }, { id: 'asc' }];
      case 'price_asc':
      case 'price_desc':
        return [{ name: 'asc' }, { id: 'asc' }];
      case 'name_desc':
        return [{ name: 'desc' }, { id: 'desc' }];
      case 'name_asc':
      default:
        return [{ name: 'asc' }, { id: 'asc' }];
    }
  }

  async create(dto: CreateProductDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const [category, baseUnit] = await Promise.all([
          tx.categories.findUnique({ where: { id: dto.category_id } }),
          tx.units.findFirst({
            where: { id: dto.base_unit_id, is_active: true },
          }),
        ]);
        if (!category)
          throw new BadRequestException('Kategori tidak ditemukan');
        if (!baseUnit)
          throw new BadRequestException(
            'Satuan dasar tidak ditemukan atau tidak aktif',
          );
        const unitIds = [...new Set(dto.variants.map((v) => v.unit_id))];
        const activeUnitCount = await tx.units.count({
          where: { id: { in: unitIds }, is_active: true },
        });
        if (activeUnitCount !== unitIds.length)
          throw new BadRequestException(
            'Satuan tidak ditemukan atau tidak aktif',
          );
        if (!dto.name.trim())
          throw new BadRequestException('Nama produk wajib diisi');
        if (dto.variants.some((variant) => !variant.name.trim()))
          throw new BadRequestException('Nama varian wajib diisi');
        dto.variants.forEach((variant) => this.parsePositiveQuantity(variant.quantity));
        return tx.products.create({
          data: {
            name: dto.name.trim(),
            category_id: dto.category_id,
            base_unit_id: dto.base_unit_id,
            variants: {
              create: dto.variants.map((variant) => this.variantData(variant)),
            },
          },
          include: productInclude,
        });
      });
    } catch (error) {
      this.throwDuplicateVariant(error);
      throw error;
    }
  }

  async update(id: string, dto: UpdateProductDto) {
    await this.findOneAdmin(id);
    if (dto.category_id) {
      const category = await this.prisma.categories.findUnique({
        where: { id: dto.category_id },
      });
      if (!category) throw new BadRequestException('Kategori tidak ditemukan');
    }
    if (dto.base_unit_id) {
      const unit = await this.prisma.units.findFirst({
        where: { id: dto.base_unit_id, is_active: true },
      });
      if (!unit)
        throw new BadRequestException(
          'Satuan dasar tidak ditemukan atau tidak aktif',
        );
    }
    return this.prisma.products.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.category_id && { category_id: dto.category_id }),
        ...(dto.base_unit_id && { base_unit_id: dto.base_unit_id }),
      },
      include: productInclude,
    });
  }

  async updateStatus(id: string, isActive: boolean) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${id}::uuid FOR UPDATE`;
      const product = await tx.products.findUnique({ where: { id } });
      if (!product) throw new NotFoundException('Produk tidak ditemukan');
      if (isActive) {
        const activeVariants = await tx.product_variants.count({
          where: { product_id: id, is_active: true },
        });
        if (activeVariants < 1)
          throw new BadRequestException(
            'Produk aktif wajib memiliki minimal satu varian aktif',
          );
      }
      return tx.products.update({
        where: { id },
        data: { is_active: isActive },
        include: productInclude,
      });
    });
  }

  async remove(id: string) {
    const product = await this.prisma.products.findUnique({ where: { id } });
    if (!product) throw new NotFoundException('Produk tidak ditemukan');
    await this.prisma.products.update({
      where: { id },
      data: { is_active: false },
    });
    return { message: 'Produk berhasil dinonaktifkan' };
  }

  async findVariants(
    productId: string,
    page = 1,
    limit = 20,
    isActive?: boolean,
  ) {
    await this.ensureProduct(productId);
    const where: Prisma.product_variantsWhereInput = {
      product_id: productId,
      ...(isActive !== undefined ? { is_active: isActive } : {}),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.product_variants.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        include: variantInclude,
      }),
      this.prisma.product_variants.count({ where }),
    ]);
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async createVariant(productId: string, dto: CreateProductVariantDto) {
    await this.ensureProduct(productId);
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Nama varian wajib diisi');
    this.assertPositiveSellingPrice(dto.selling_price);
    this.parsePositiveQuantity(dto.quantity);
    await this.assertActiveUnits([dto.unit_id]);
    try {
      return await this.prisma.product_variants.create({
        data: {
          product_id: productId,
          unit_id: dto.unit_id,
          name,
          quantity: this.parsePositiveQuantity(dto.quantity),
          selling_price: dto.selling_price,
        },
        include: variantInclude,
      });
    } catch (error) {
      this.throwDuplicateVariant(error);
      throw error;
    }
  }

  async updateVariant(
    productId: string,
    variantId: string,
    dto: UpdateProductVariantDto,
  ) {
    await this.ensureProduct(productId);
    const variant = await this.prisma.product_variants.findFirst({
      where: { id: variantId, product_id: productId },
    });
    if (!variant) throw new NotFoundException('Varian produk tidak ditemukan');
    if (dto.name !== undefined && !dto.name.trim())
      throw new BadRequestException('Nama varian wajib diisi');
    if (dto.selling_price !== undefined)
      this.assertPositiveSellingPrice(dto.selling_price);
    if (dto.quantity !== undefined) this.parsePositiveQuantity(dto.quantity);
    if (dto.unit_id) await this.assertActiveUnits([dto.unit_id]);
    try {
      return await this.prisma.product_variants.update({
        where: { id: variantId },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.unit_id && { unit_id: dto.unit_id }),
          ...(dto.quantity !== undefined && {
            quantity: this.parsePositiveQuantity(dto.quantity),
          }),
          ...(dto.selling_price !== undefined && {
            selling_price: dto.selling_price,
          }),
        },
        include: variantInclude,
      });
    } catch (error) {
      this.throwDuplicateVariant(error);
      throw error;
    }
  }

  async updateVariantStatus(
    productId: string,
    variantId: string,
    isActive: boolean,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize status changes per product so concurrent requests cannot
      // both observe two active variants and deactivate each other's last one.
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
      const product = await tx.products.findUnique({
        where: { id: productId },
      });
      if (!product) throw new NotFoundException('Produk tidak ditemukan');
      const variant = await tx.product_variants.findFirst({
        where: { id: variantId, product_id: productId },
      });
      if (!variant)
        throw new NotFoundException('Varian produk tidak ditemukan');
      if (product.is_active && variant.is_active && !isActive) {
        const activeCount = await tx.product_variants.count({
          where: { product_id: productId, is_active: true },
        });
        if (activeCount <= 1)
          throw new BadRequestException(
            'Produk aktif wajib memiliki minimal satu varian aktif',
          );
      }
      return tx.product_variants.update({
        where: { id: variantId },
        data: { is_active: isActive },
        include: variantInclude,
      });
    });
  }

  async uploadImage(id: string, file: Express.Multer.File) {
    const product = await this.ensureProduct(id);
    const { publicUrl } = await this.storage.uploadProductImage(file, id);
    try {
      const updated = await this.prisma.products.update({
        where: { id },
        data: { image_url: publicUrl },
        select: { id: true, name: true, image_url: true, updated_at: true },
      });
      if (product.image_url) {
        const oldPath = this.storage.extractPathFromUrl(product.image_url);
        if (oldPath) await this.storage.deleteByPath(oldPath);
      }
      return updated;
    } catch (error) {
      const newPath = this.storage.extractPathFromUrl(publicUrl);
      if (newPath) await this.storage.deleteByPath(newPath);
      throw error;
    }
  }

  async removeImage(id: string) {
    const product = await this.ensureProduct(id);
    if (!product.image_url) return { message: 'Produk tidak punya gambar' };
    await this.prisma.products.update({
      where: { id },
      data: { image_url: null },
    });
    const path = this.storage.extractPathFromUrl(product.image_url);
    if (path) await this.storage.deleteByPath(path);
    return { message: 'Gambar berhasil dihapus' };
  }

  private async ensureProduct(id: string) {
    const product = await this.prisma.products.findUnique({ where: { id } });
    if (!product) throw new NotFoundException('Produk tidak ditemukan');
    return product;
  }

  private async assertActiveUnits(unitIds: string[]) {
    const uniqueIds = [...new Set(unitIds)];
    const units = await this.prisma.units.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, is_active: true },
    });
    if (units.length !== uniqueIds.length)
      throw new NotFoundException('Satuan tidak ditemukan');
    if (units.some((unit) => !unit.is_active))
      throw new BadRequestException('Satuan tidak aktif');
  }

  private variantData(dto: CreateProductVariantDto) {
    return {
      name: dto.name.trim(),
      unit: { connect: { id: dto.unit_id } },
      quantity: this.parsePositiveQuantity(dto.quantity),
      selling_price: dto.selling_price,
    };
  }

  private parsePositiveQuantity(value: string): Prisma.Decimal {
    const quantity = new Prisma.Decimal(value);
    if (quantity.lte(0))
      throw new BadRequestException('Quantity harus lebih besar dari 0');
    return quantity;
  }

  private assertPositiveSellingPrice(value: number): void {
    if (!Number.isInteger(value) || value <= 0)
      throw new BadRequestException('Harga jual harus berupa integer lebih besar dari 0');
  }

  private throwDuplicateVariant(error: unknown): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'Nama varian sudah digunakan dalam produk ini',
      );
    }
  }
}
