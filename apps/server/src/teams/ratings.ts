import type { Db } from '../db/index.ts'

/** D-10 seeding: a pair by the sum of doubles ratings (singles / start level as fallback), a team by its top-3 singles sum. */
export async function teamSeedRating(trx: Db, kind: 'pair' | 'team', roster: readonly number[]): Promise<number> {
  if (!roster.length) return 0
  if (kind === 'pair') return (await pairSeedRatings(trx, [roster]))[0]!
  const rows = await playerSeedRatings(trx, [...roster])
  const values = rows.map((row) => row.singles ?? row.start_level).sort((a, b) => b - a)
  return values.slice(0, 3).reduce((sum, rating) => sum + rating, 0)
}

function playerSeedRatings(trx: Db, playerIds: number[]) {
  return trx
    .selectFrom('players as p')
    .leftJoin('player_ratings as s', (j) => j.onRef('s.player_id', '=', 'p.id').on('s.kind', '=', 'singles'))
    .leftJoin('player_ratings as d', (j) => j.onRef('d.player_id', '=', 'p.id').on('d.kind', '=', 'doubles'))
    .select(['p.id', 'p.start_level', 's.rating as singles', 'd.rating as doubles'])
    .where('p.id', 'in', playerIds)
    .execute()
}

export async function pairSeedRatings(trx: Db, rosters: readonly (readonly number[])[]) {
  const ids = [...new Set(rosters.flat())]
  const ratings = new Map(ids.length ? (await playerSeedRatings(trx, ids)).map((row) => [row.id, doublesSeed(row)]) : [])
  return rosters.map((roster) => [...new Set(roster)]
    .map((id) => ratings.get(id) ?? 0)
    .sort((a, b) => b - a)
    .slice(0, 2)
    .reduce((sum, rating) => sum + rating, 0))
}

const doublesSeed = (row: { doubles: number | null; singles: number | null; start_level: number }) => row.doubles ?? row.singles ?? row.start_level
