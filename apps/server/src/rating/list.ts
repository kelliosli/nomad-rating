import { sql } from 'kysely'
import type { RatingParams } from '@nomad/engine'
import { db } from '../db/index.ts'

export type RatingListFilter = {
  kind: 'singles' | 'doubles'
  city?: string
  gender?: 'm' | 'f'
  ageMin?: number
  ageMax?: number
  activeSince?: Date
  includeUnrated?: boolean
}

export function listedRatings(params: Pick<RatingParams, 'rttfA' | 'rttfB' | 'floor'>, f: RatingListFilter) {
  const year = new Date().getFullYear()
  let players = db
    .selectFrom('players as p')
    .leftJoin('player_ratings as r', (join) => join
      .onRef('r.player_id', '=', 'p.id')
      .on('r.kind', '=', f.kind)
      .on('r.rating', 'is not', null))
    .leftJoin('cities as c', 'c.id', 'p.city_id')
    .select([
      sql<string>`'p' || p.id`.as('key'),
      sql<number | null>`p.id`.as('player_id'),
      sql<number | null>`null::int`.as('rttf_profile_id'),
      sql<string | null>`null::text`.as('rttf_id'),
      sql<string>`p.first_name`.as('first_name'),
      sql<string>`p.last_name`.as('last_name'),
      sql<'m' | 'f' | null>`p.gender`.as('gender'),
      sql<number | null>`p.birth_year`.as('birth_year'),
      sql<string | null>`p.photo_url`.as('photo_url'),
      sql<number | null>`p.city_id`.as('city_id'),
      sql<string | null>`c.name_ru`.as('city'),
      sql<number | null>`r.rating`.as('rating'),
      sql<number | null>`r.matches`.as('matches'),
      sql<number | null>`r.wins`.as('wins'),
      sql<string>`p.search_name`.as('search_name'),
    ])
  if (!f.includeUnrated) players = players.where('r.rating', 'is not', null)
  if (f.city) players = players.where('c.slug', '=', f.city)
  if (f.gender) players = players.where('p.gender', '=', f.gender)
  if (f.ageMin != null) players = players.where('p.birth_year', '<=', year - f.ageMin)
  if (f.ageMax != null) players = players.where('p.birth_year', '>=', year - f.ageMax)
  const since = f.activeSince
  if (since) players = players.where((eb) => eb.or([eb('r.last_rated_at', '>', since), eb('r.last_rated_at', 'is', null)]))

  let rttf = db
    .selectFrom('rttf_profiles as f')
    .leftJoin('cities as c', 'c.name_ru', 'f.city')
    .select([
      sql<string>`'r' || f.id`.as('key'),
      sql<number | null>`null::int`.as('player_id'),
      sql<number | null>`f.id`.as('rttf_profile_id'),
      sql<string | null>`f.rttf_id`.as('rttf_id'),
      sql<string>`split_part(f.full_name, ' ', 2)`.as('first_name'),
      sql<string>`split_part(f.full_name, ' ', 1)`.as('last_name'),
      sql<'m' | 'f' | null>`null::text`.as('gender'),
      sql<number | null>`f.birth_year`.as('birth_year'),
      sql<string | null>`null::text`.as('photo_url'),
      sql<number | null>`c.id`.as('city_id'),
      sql<string | null>`coalesce(c.name_ru, nullif(f.city, ''))`.as('city'),
      sql<number>`greatest(${params.floor}::int, floor(${String(params.rttfA)}::numeric * f.rating + ${String(params.rttfB)}::numeric + 0.5)::int)`.as('rating'),
      sql<number | null>`null::int`.as('matches'),
      sql<number | null>`null::int`.as('wins'),
      sql<string>`f.search_name`.as('search_name'),
    ])
    .where('f.player_id', 'is', null)
  if (f.kind !== 'singles' || f.gender) rttf = rttf.where(sql<boolean>`false`)
  if (f.city) rttf = rttf.where('c.slug', '=', f.city)
  if (f.ageMin != null) rttf = rttf.where('f.birth_year', '<=', year - f.ageMin)
  if (f.ageMax != null) rttf = rttf.where('f.birth_year', '>=', year - f.ageMax)

  return players.unionAll(rttf)
}

export const rttfProfileUrl = (rttfId: string | null) => (rttfId && /^\d+$/.test(rttfId) ? `https://rttf.ru/players/${rttfId}` : null)
