import { sql } from 'kysely'
import type { Transaction } from '../db/index.ts'
import type { Database } from '../db/types.ts'

/** Mark the participants present for a simulated tournament at its historical start time. */
export async function seedCheckins(trx: Transaction<Database>, tournamentId: number, startsAt: Date) {
  await trx
    .updateTable('entries')
    .set({
      status: 'checked_in',
      checked_in_at: startsAt,
      checked_in_players: sql<number[]>`coalesce(roster, '{}')`,
    })
    .where('tournament_id', '=', tournamentId)
    .where('status', '=', 'paid')
    .execute()
}
