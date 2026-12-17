import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE teams ADD COLUMN tournament_id integer REFERENCES tournaments ON DELETE CASCADE;
    CREATE TABLE tournament_pair_invitations (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tournament_id integer NOT NULL REFERENCES tournaments ON DELETE CASCADE,
      sender_id integer NOT NULL REFERENCES players,
      partner_id integer NOT NULL REFERENCES players,
      status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'accepted', 'declined', 'revoked', 'expired')),
      expires_at timestamptz NOT NULL,
      entry_id integer REFERENCES entries ON DELETE SET NULL,
      CHECK (sender_id <> partner_id)
    );
    CREATE UNIQUE INDEX tournament_pair_outgoing ON tournament_pair_invitations (tournament_id, sender_id) WHERE status = 'sent';
    CREATE INDEX tournament_pair_incoming ON tournament_pair_invitations (tournament_id, partner_id);
  `.execute(db)
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE tournament_pair_invitations;
    ALTER TABLE teams DROP COLUMN tournament_id;
  `.execute(db)
}
