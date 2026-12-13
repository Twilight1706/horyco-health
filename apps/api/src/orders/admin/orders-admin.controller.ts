import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { SKIP_ALL_THROTTLE } from '../../common/throttler/throttle-names';
import { Role } from '@eatfit/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { OrdersService } from '../orders.service';
import { OrderQueryDto } from '../dto/order-query.dto';
import { UpdateStatusDto } from '../dto/update-status.dto';
import { CreateAdminOrderDto } from '../dto/create-admin-order.dto';

/** Управление заказами: обзор (админ) и смена статусов (персонал; права — в FSM). */
@Controller('admin/orders')
@SkipThrottle(SKIP_ALL_THROTTLE)
export class OrdersAdminController {
  constructor(private readonly orders: OrdersService) {}

  @Roles(Role.Admin)
  @Post()
  create(@Body() dto: CreateAdminOrderDto) {
    return this.orders.createAdminOrders(dto);
  }

  @Roles(Role.Admin, Role.Cook, Role.Courier)
  @Get()
  list(@Query() query: OrderQueryDto) {
    return this.orders.listAll(query.status);
  }

  @Roles(Role.Admin, Role.Cook, Role.Courier)
  @Get(':id')
  getOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.getAdmin(id);
  }

  /** Удалить ошибочный заказ (возврат денег на баланс, исчезает из статистики). */
  @Roles(Role.Admin)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.deleteOrder(id);
  }

  // Конкретные права на переход проверяет FSM (assertTransition) по роли актора.
  @Roles(Role.Admin, Role.Cook, Role.Courier)
  @Post(':id/status')
  transition(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStatusDto) {
    return this.orders.transition(id, dto.status);
  }
}
