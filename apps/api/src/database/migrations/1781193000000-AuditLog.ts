import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Журнал действий (кто что сделал) + кто создал заказ.
 */
export class AuditLog1781193000000 implements MigrationInterface {
  name = 'AuditLog1781193000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "audit_log" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "business_id" uuid NOT NULL,
        "actor_id" uuid,
        "actor_name" character varying,
        "actor_role" character varying,
        "action" character varying NOT NULL,
        "entity_type" character varying,
        "entity_id" uuid,
        "summary" text NOT NULL DEFAULT '',
        "details" jsonb,
        CONSTRAINT "PK_audit_log_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_audit_log_business_created" ON "audit_log" ("business_id", "created_at" DESC)`);
    await queryRunner.query(`
      ALTER TABLE "audit_log" ADD CONSTRAINT "FK_audit_log_business"
        FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "created_by_id" uuid`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "created_by_name" character varying`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "created_by_name"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "created_by_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "audit_log"`);
  }
}
