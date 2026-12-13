import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@eatfit/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { UpdateAdminClientDto } from '../dto/update-admin-client.dto';
import { ClientsService } from '../clients.service';
import { ClientSearchQueryDto } from '../dto/client-search-query.dto';
import { CreateAdminClientDto } from '../dto/create-admin-client.dto';
import { OrdersService } from '../../orders/orders.service';

/**
 * Админ-управление клиентами: поиск (живой фильтр) и просмотр карточки — оба скоуплены
 * бизнесом актора. Роли сотрудников НЕ управляются здесь: авторизация выводится из
 * business_members, а не из глобального clients.role (см. membership.util). Эндпоинт
 * глобальной смены роли удалён, чтобы исключить путь повышения прав через legacy-колонку.
 */
@Controller('admin/clients')
@Roles(Role.Admin)
export class ClientsAdminController {
  constructor(
    private readonly clients: ClientsService,
    private readonly orders: OrdersService,
  ) {}

  @Get()
  search(@Query() query: ClientSearchQueryDto) {
    return this.clients.search(query.query);
  }

  @Post()
  create(@Body() dto: CreateAdminClientDto) {
    return this.clients.createAdmin(dto);
  }

  @Get(':id/crm')
  getCrm(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.getCrmDetail(id);
  }

  @Get(':id/orders')
  async getOrders(@Param('id', ParseUUIDPipe) id: string) {
    const rows = await this.clients.getClientOrders(id, 30);
    return Promise.all(rows.map((o) => this.orders.getAdmin(o.id)));
  }

  /** Изменить имя / телефон / адрес клиента. */
  @Put(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAdminClientDto) {
    return this.clients.updateAdmin(id, dto);
  }

  @Get(':id/history')
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.historyForAdmin(id);
  }

  /** Одобрить нового клиента (заявка из бота/Mini App). */
  @Post(':id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.approve(id);
  }

  @Post(':id/block')
  block(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.block(id);
  }

  /** Удалить клиента и его историю (необратимо). */
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.deleteClient(id);
  }

  @Get(':id')
  getOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.getByIdAdmin(id);
  }
}
