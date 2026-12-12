import { IsIn, IsNumber, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../entities/expense.entity';

export class CreateExpenseDto {
  @IsIn(EXPENSE_CATEGORIES as unknown as string[])
  category!: ExpenseCategory;

  @IsNumber()
  @Min(1)
  amount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  /** YYYY-MM-DD; по умолчанию — сегодня (в часовом поясе бизнеса). */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string;
}
