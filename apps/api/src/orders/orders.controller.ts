import { Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';

/** Заказы текущего клиента. */
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** Клиенты больше не оформляют заказы сами — заказы создаёт администратор (POST /admin/orders). */
  @Post()
  create(@Body() _dto: CreateOrderDto) {
    throw new ForbiddenException('Заказы оформляет администратор / Buyurtmalarni administrator rasmiylashtiradi');
  }

  @Get()
  listMy() {
    return this.orders.listMy();
  }

  @Get(':id')
  getMy(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.getMy(id);
  }
}
