import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 1) Статус клиента «pending» — новый клиент ждёт одобрения админа.
 * 2) Баланс может уходить в минус — снимаем CHECK (balance >= 0).
 * 3) Таблица тарифов (информация для клиентов; наполняется дефолтами при первом чтении).
 */
export class ApprovalNegativeBalanceTariffs1781191000000 implements MigrationInterface {
  name = 'ApprovalNegativeBalanceTariffs1781191000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."business_customers_status_enum" ADD VALUE IF NOT EXISTS 'pending'`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_customers" DROP CONSTRAINT IF EXISTS "CHK_34f4e709f83fd8142f599a1019"`,
    );
    await queryRunner.query(`
      CREATE TABLE "tariffs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "business_id" uuid NOT NULL,
        "kind" character varying NOT NULL DEFAULT 'daily',
        "name_ru" character varying NOT NULL,
        "name_uz" character varying NOT NULL,
        "meals_count" integer NOT NULL DEFAULT 0,
        "desserts_count" integer NOT NULL DEFAULT 0,
        "days_count" integer NOT NULL DEFAULT 1,
        "meals_price" numeric(12,2) NOT NULL DEFAULT 0,
        "courier_fee" numeric(12,2) NOT NULL DEFAULT 0,
        "sort_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_tariffs_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_tariffs_business_sort" ON "tariffs" ("business_id", "sort_order")`);
    await queryRunner.query(`
      ALTER TABLE "tariffs" ADD CONSTRAINT "FK_tariffs_business"
        FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tariffs"`);
    // Значение enum 'pending' и CHECK(balance >= 0) намеренно не возвращаем:
    // при наличии отрицательных балансов откат был бы небезопасен.
  }
}
