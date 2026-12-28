import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateProductVariantDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsUUID('4')
  unit_id: string;

  // Keep Decimal input as text so its precision is not lost through JS floats.
  @IsString()
  @Matches(/^(?:0|[1-9]\d*)(?:\.\d{1,3})?$/)
  quantity: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  selling_price: number;
}
