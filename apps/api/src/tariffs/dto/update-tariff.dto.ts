import { IsBoolean, IsNumber, IsOptional, Min } from 'class-validator';

export class UpdateTariffDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  mealsPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  courierFee?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
