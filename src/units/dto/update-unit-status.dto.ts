import { IsBoolean } from 'class-validator';

export class UpdateUnitStatusDto {
  @IsBoolean()
  is_active: boolean;
}
