import { Body, Controller, Get, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { Role } from '@eatfit/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { TariffsService } from './tariffs.service';
import { UpdateTariffDto } from './dto/update-tariff.dto';

/** Тарифы: список для клиентов (справочно) и управление для администратора. */
@Controller()
export class TariffsController {
  constructor(private readonly tariffs: TariffsService) {}

  @Get('tariffs')
  list() {
    return this.tariffs.listActiveDto();
  }

  @Get('admin/tariffs')
  @Roles(Role.Admin)
  listAdmin() {
    return this.tariffs.listAllAdmin();
  }

  @Patch('admin/tariffs/:id')
  @Roles(Role.Admin)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTariffDto) {
    return this.tariffs.update(id, dto);
  }
}
