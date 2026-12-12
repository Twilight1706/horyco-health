import { Module } from '@nestjs/common';
import { ExpensesController } from './expenses.controller';
import { ExpensesRepository, ExpensesService } from './expenses.service';

@Module({
  controllers: [ExpensesController],
  providers: [ExpensesRepository, ExpensesService],
  exports: [ExpensesService],
})
export class ExpensesModule {}
