// Issue #30: new rating rules — rating from day one, club-assigned levels, return-after-break counter,
// adjustments per rating kind, league rating time, the legacy calibration set and backups for the transition.

import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE player_ratings DROP CONSTRAINT IF EXISTS player_ratings_source_check;
    ALTER TABLE player_ratings ADD CONSTRAINT player_ratings_source_check CHECK (source IN ('level', 'club_level', 'calibration', 'rttf', 'admin'));
    ALTER TABLE player_ratings ADD COLUMN return_left integer NOT NULL DEFAULT 0;

    ALTER TABLE players ADD COLUMN level_by_club boolean NOT NULL DEFAULT false;
    UPDATE players SET level_by_club = true WHERE added_by_club_id IS NOT NULL;

    ALTER TABLE rating_adjustments ADD COLUMN kind text NOT NULL DEFAULT 'singles' CHECK (kind IN ('singles', 'doubles'));
    CREATE INDEX rating_adjustments_player ON rating_adjustments (player_id, created_at);

    ALTER TABLE league_fixtures ADD COLUMN rated_at timestamptz;
    UPDATE league_fixtures SET rated_at = coalesce(starts_at, created_at) WHERE rating_home IS NOT NULL;

    CREATE TABLE rating_legacy_calibration (
      player_id integer NOT NULL REFERENCES players ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('singles', 'doubles')),
      PRIMARY KEY (player_id, kind)
    );

    CREATE TABLE rating_backups (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      created_by integer REFERENCES users ON DELETE SET NULL,
      reason text NOT NULL,
      data jsonb NOT NULL
    );
  `.execute(db)
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE rating_backups, rating_legacy_calibration;
    ALTER TABLE league_fixtures DROP COLUMN rated_at;
    DROP INDEX rating_adjustments_player;
    ALTER TABLE rating_adjustments DROP COLUMN kind;
    ALTER TABLE players DROP COLUMN level_by_club;
    ALTER TABLE player_ratings DROP COLUMN return_left;
    UPDATE player_ratings SET source = NULL WHERE source IN ('level', 'club_level');
    ALTER TABLE player_ratings DROP CONSTRAINT player_ratings_source_check;
    ALTER TABLE player_ratings ADD CONSTRAINT player_ratings_source_check CHECK (source IN ('calibration', 'rttf', 'admin'));
  `.execute(db)
}
