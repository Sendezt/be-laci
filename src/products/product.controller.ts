import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { ProductService } from './product.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateProductStatusDto } from './dto/update-product-status.dto';
import { QueryProductDto } from './dto/query-product.dto';
import { QueryProductAdminDto } from './dto/query-product-admin.dto';
import { CreateProductVariantDto } from './dto/create-product-variant.dto';
import { UpdateProductVariantDto } from './dto/update-product-variant.dto';
import { UpdateProductVariantStatusDto } from './dto/update-product-variant-status.dto';
import { QueryProductVariantDto } from './dto/query-product-variant.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';

const MAX_SIZE = 5 * 1024 * 1024; // 5 mb
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];

@Controller('products')
export class ProductController {
  constructor(private readonly products: ProductService) {}

  // Admin Read
  @Get('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  findAllAdmin(@Query() query: QueryProductAdminDto) {
    return this.products.findAllAdmin(query);
  }

  @Get('admin/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  findOneAdmin(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.findOneAdmin(id);
  }

  @Get(':productId/variants')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  findVariants(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query() query: QueryProductVariantDto,
  ) {
    return this.products.findVariants(
      productId,
      query.page,
      query.limit,
      query.is_active,
    );
  }

  @Post(':productId/variants')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  createVariant(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: CreateProductVariantDto,
  ) {
    return this.products.createVariant(productId, dto);
  }

  @Patch(':productId/variants/:variantId/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  updateVariantStatus(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: UpdateProductVariantStatusDto,
  ) {
    return this.products.updateVariantStatus(
      productId,
      variantId,
      dto.is_active,
    );
  }

  @Patch(':productId/variants/:variantId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  updateVariant(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: UpdateProductVariantDto,
  ) {
    return this.products.updateVariant(productId, variantId, dto);
  }

  // Public
  @Get()
  findAll(@Query() query: QueryProductDto) {
    return this.products.findAllPublic(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.findOnePublic(id);
  }

  // Admin Only
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  create(@Body() dto: CreateProductDto) {
    return this.products.create(dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.products.update(id, dto);
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  updateStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProductStatusDto,
  ) {
    return this.products.updateStatus(id, dto.is_active);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.products.remove(id);
  }

  @Post(':id/image')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(), // ⬅️ PENTING: bukan diskStorage
      limits: { fileSize: MAX_SIZE },
      fileFilter: (_req, file, cb) => {
        if (!ALLOWED_MIME.includes(file.mimetype)) {
          return cb(
            new BadRequestException('Format gambar harus JPEG, PNG, atau WebP'),
            false,
          );
        }
        cb(null, true);
      },
    }),
  )
  uploadImage(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('File gambar wajib diunggah');
    return this.products.uploadImage(id, file);
  }

  @Delete(':id/image')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  removeImage(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.removeImage(id);
  }
}
