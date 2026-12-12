import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@eatfit/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { ExpensesService } from './expenses.service';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { RangeQueryDto } from './dto/range-query.dto';

/** Расходы (вносит повар или админ) и панель прибыли/убытка (только админ). */
@Controller('admin')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Post('expenses')
  @Roles(Role.Admin, Role.Cook)
  create(@Body() dto: CreateExpenseDto) {
    return this.expenses.create(dto);
  }

  @Get('expenses')
  @Roles(Role.Admin, Role.Cook)
  list(@Query() q: RangeQueryDto) {
    return this.expenses.list(q.from, q.to);
  }

  @Delete('expenses/:id')
  @Roles(Role.Admin, Role.Cook)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.expenses.remove(id);
  }

  @Get('finance/stats')
  @Roles(Role.Admin)
  stats(@Query() q: RangeQueryDto) {
    return this.expenses.stats(q.from, q.to);
  }
}
