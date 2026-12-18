import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE users ADD COLUMN last_club_id integer REFERENCES clubs(id) ON DELETE SET NULL`.execute(db)
  await sql`CREATE INDEX users_last_club_id_idx ON users (last_club_id) WHERE last_club_id IS NOT NULL`.execute(db)
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE users DROP COLUMN last_club_id`.execute(db)
}
