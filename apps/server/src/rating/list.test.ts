import { afterAll, describe, expect, it } from 'vitest'

const enabled = Boolean(process.env.DATABASE_URL)

describe.skipIf(!enabled)('rating list (database)', () => {
  const created: number[] = []
  let close: (() => Promise<void>) | undefined

  afterAll(async () => {
    if (!close) return
    const { db } = await import('../db/index.ts')
    if (created.length) await db.deleteFrom('rttf_profiles').where('id', 'in', created).execute()
    await close()
  })

  it('lists level-only players and unclaimed RTTF profiles once, at the transferred rating', async () => {
    const { db } = await import('../db/index.ts')
    const { rttfToElo } = await import('@nomad/engine')
    const { listedRatings } = await import('./list.ts')
    const { ratingParams } = await import('./service.ts')
    close = () => db.destroy()
    const params = await ratingParams(db)

    const holder = await db
      .selectFrom('player_ratings as r')
      .select('r.player_id')
      .where('r.kind', '=', 'singles')
      .where('r.rating', 'is not', null)
      .where('r.rated_matches', '=', 0)
      .where((eb) => eb.not(eb.exists(eb.selectFrom('rttf_profiles as f').whereRef('f.player_id', '=', 'r.player_id').select('f.id'))))
      .executeTakeFirst()
    expect(holder, 'seeded player with a start level only').toBeTruthy()
    if (!holder) return

    const add = (rating: number, playerId: number | null) =>
      db
        .insertInto('rttf_profiles')
        .values({ full_name: `Тестов${created.length} Рейтинг`, search_name: `тестов${created.length} рейтинг`, rating, player_id: playerId })
        .returning('id')
        .executeTakeFirstOrThrow()
    const free = await add(10, null)
    const claimed = await add(700, holder.player_id)
    created.push(free.id, claimed.id)

    const rows = await db.selectFrom(listedRatings(params, { kind: 'singles' }).as('x')).select(['x.key', 'x.rating']).execute()
    const byKey = new Map(rows.map((r) => [r.key, r.rating]))
    expect(byKey.get(`r${free.id}`)).toBe(rttfToElo(10, params))
    expect(byKey.has(`r${claimed.id}`)).toBe(false)
    expect(byKey.has(`p${holder.player_id}`)).toBe(true)

    const doubles = await db.selectFrom(listedRatings(params, { kind: 'doubles' }).as('x')).select('x.key').where('x.rttf_profile_id', 'is not', null).execute()
    expect(doubles).toEqual([])
  })
})
