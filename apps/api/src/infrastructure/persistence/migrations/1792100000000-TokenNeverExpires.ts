import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TokenNeverExpires1792100000000 implements MigrationInterface {
  name = 'TokenNeverExpires1792100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "api_token" ADD "never_expires" boolean NOT NULL DEFAULT false`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "api_token" DROP COLUMN "never_expires"`);
  }
}
