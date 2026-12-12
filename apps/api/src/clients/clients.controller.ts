import { Body, Controller, Get, Put } from '@nestjs/common';
import { AllowPending } from '../common/decorators/allow-pending.decorator';
import { ClientsService } from './clients.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

/** Профиль текущего клиента. Контекст — из CLS (actor), без id в пути → нет IDOR. */
@Controller('me')
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  @AllowPending()
  me() {
    return this.clients.getMyProfile();
  }

  /** История пополнений и покупок с датами. */
  @Get('history')
  history() {
    return this.clients.myHistory();
  }

  @Put()
  @AllowPending()
  update(@Body() dto: UpdateProfileDto) {
    return this.clients.updateMyProfile(dto);
  }
}
