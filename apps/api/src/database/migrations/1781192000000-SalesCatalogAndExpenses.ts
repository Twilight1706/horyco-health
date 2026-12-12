import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 1) menu_items.sale_group — группа «быстрой продажи» в админке (tariff | item | delivery).
 * 2) tariffs.menu_item_id — связь тарифа с позицией меню, по которой он продаётся.
 * 3) expenses — расходы бизнеса (ингредиенты, зарплата, аренда, ...) для панели прибыли/убытка.
 */
export class SalesCatalogAndExpenses1781192000000 implements MigrationInterface {
  name = 'SalesCatalogAndExpenses1781192000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "sale_group" character varying`);
    await queryRunner.query(`ALTER TABLE "tariffs" ADD COLUMN IF NOT EXISTS "menu_item_id" uuid`);
    // Администратор без Telegram (вход по телефону/паролю) тоже может пополнять баланс.
    await queryRunner.query(`ALTER TABLE "deposits" ALTER COLUMN "admin_telegram_id" DROP NOT NULL`);
    await queryRunner.query(`
      CREATE TABLE "expenses" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "business_id" uuid NOT NULL,
        "created_by_id" uuid,
        "category" character varying NOT NULL DEFAULT 'other',
        "amount" numeric(12,2) NOT NULL,
        "note" text,
        "spent_on" date NOT NULL DEFAULT CURRENT_DATE,
        CONSTRAINT "PK_expenses_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_expenses_amount_positive" CHECK ("amount" > 0)
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_expenses_business_date" ON "expenses" ("business_id", "spent_on")`);
    await queryRunner.query(`
      ALTER TABLE "expenses" ADD CONSTRAINT "FK_expenses_business"
        FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`
      ALTER TABLE "expenses" ADD CONSTRAINT "FK_expenses_created_by"
        FOREIGN KEY ("created_by_id") REFERENCES "clients"("id") ON DELETE SET NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "expenses"`);
    await queryRunner.query(`ALTER TABLE "tariffs" DROP COLUMN IF EXISTS "menu_item_id"`);
    await queryRunner.query(`ALTER TABLE "menu_items" DROP COLUMN IF EXISTS "sale_group"`);
  }
}
