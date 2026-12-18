import { Migrator } from 'kysely/migration'
import type { Migration, MigrationProvider } from 'kysely/migration'
import { db } from './index.ts'
import * as m0001 from './migrations/0001_init.ts'
import * as m0002 from './migrations/0002_accounts_clubs.ts'
import * as m0003 from './migrations/0003_conduct.ts'
import * as m0004 from './migrations/0004_rating_notify.ts'
import * as m0005 from './migrations/0005_teams_leagues.ts'
import * as m0006 from './migrations/0006_booking_admin.ts'
import * as m0007 from './migrations/0007_cities_locale.ts'
import * as m0100 from './migrations/0100_conduct_member_checkin.ts'
import * as m0140 from './migrations/0140_notify_lang.ts'
import * as m0200 from './migrations/0200_format_templates.ts'
import * as m0210 from './migrations/0210_conduct_ops.ts'
import * as m0230 from './migrations/0230_league_draft.ts'
import * as m0240 from './migrations/0240_club_documents.ts'
import * as m0250 from './migrations/0250_team_start_level.ts'
import * as m0300 from './migrations/0300_admin_lifecycle_flags.ts'
import * as m0400 from './migrations/0400_brackets_draft.ts'
import * as m0430 from './migrations/0430_profile_claim_disputes.ts'
import * as m0440 from './migrations/0440_club_contact_phone.ts'
import * as m0450 from './migrations/0450_tournament_categories.ts'
import * as m0460 from './migrations/0460_profile_rank_min_players.ts'
import * as m0470 from './migrations/0470_rating_rules.ts'
import * as m0480 from './migrations/0480_tournament_preparation.ts'

import * as m0490 from './migrations/0490_tournament_pairs.ts'
import * as m0500 from './migrations/0500_last_club.ts'

// Migrations are listed explicitly (works the same from sources and from a bundle).
const migrations: Record<string, Migration> = {
  '0001_init': m0001,
  '0002_accounts_clubs': m0002,
  '0003_conduct': m0003,
  '0004_rating_notify': m0004,
  '0005_teams_leagues': m0005,
  '0006_booking_admin': m0006,
  '0007_cities_locale': m0007,
  '0100_conduct_member_checkin': m0100,
  '0140_notify_lang': m0140,
  '0200_format_templates': m0200,
  '0210_conduct_ops': m0210,
  '0230_league_draft': m0230,
  '0240_club_documents': m0240,
  '0250_team_start_level': m0250,
  '0300_admin_lifecycle_flags': m0300,
  '0400_brackets_draft': m0400,
  '0430_profile_claim_disputes': m0430,
  '0440_club_contact_phone': m0440,
  '0450_tournament_categories': m0450,
  '0460_profile_rank_min_players': m0460,
  '0470_rating_rules': m0470,
  '0480_tournament_preparation': m0480,
  '0490_tournament_pairs': m0490,
  '0500_last_club': m0500,
}

const provider: MigrationProvider = { getMigrations: async () => migrations }

export async function migrateToLatest(): Promise<void> {
  // The fork may have applied 0480 before the independent upstream 0470 migration.
  const migrator = new Migrator({ db, provider, allowUnorderedMigrations: true })
  const { error, results } = await migrator.migrateToLatest()
  for (const r of results ?? []) console.log(`migration ${r.migrationName}: ${r.status}`)
  if (error) throw error
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('migrate.ts')) {
  migrateToLatest()
    .then(() => db.destroy())
    .catch(async (e) => {
      console.error(e)
      await db.destroy()
      process.exit(1)
    })
}
