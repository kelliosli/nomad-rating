import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE players ADD COLUMN sport_rank text`.execute(db)
  await sql`ALTER TABLE tournaments ALTER COLUMN min_participants SET DEFAULT 2`.execute(db)
  await sql`UPDATE tournaments SET min_participants = 2 WHERE status IN ('draft', 'published', 'registration_closed')`.execute(db)
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE tournaments ALTER COLUMN min_participants SET DEFAULT 4`.execute(db)
  await sql`ALTER TABLE players DROP COLUMN sport_rank`.execute(db)
}
