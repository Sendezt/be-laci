import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CreateProductVariantDto } from './create-product-variant.dto';

export class CreateProductDto {
  @IsString()
  @IsNotEmpty({ message: 'Nama produk wajib diisi' })
  @MinLength(2)
  @MaxLength(150)
  name: string;

  @IsUUID('4')
  category_id: string;

  @IsUUID('4')
  base_unit_id: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Produk wajib memiliki minimal satu varian' })
  @ValidateNested({ each: true })
  @Type(() => CreateProductVariantDto)
  variants: CreateProductVariantDto[];
}
