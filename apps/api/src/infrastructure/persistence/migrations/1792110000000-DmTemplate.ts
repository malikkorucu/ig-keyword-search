import { DEFAULT_DM_TEMPLATE } from '@igw/shared';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DmTemplate1792110000000 implements MigrationInterface {
  name = 'DmTemplate1792110000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "app_settings" ADD "dm_template" text`);
    await q.query(`UPDATE "app_settings" SET "dm_template" = $1`, [DEFAULT_DM_TEMPLATE]);
    await q.query(`ALTER TABLE "app_settings" ALTER COLUMN "dm_template" SET NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "app_settings" DROP COLUMN "dm_template"`);
  }
}
