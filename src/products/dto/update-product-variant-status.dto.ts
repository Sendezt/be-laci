import { IsBoolean } from 'class-validator';

export class UpdateProductVariantStatusDto {
  @IsBoolean()
  is_active: boolean;
}
