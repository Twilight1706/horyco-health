import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/** Изменение данных клиента админом (имя, телефон, адрес). */
export class UpdateAdminClientDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;
}
