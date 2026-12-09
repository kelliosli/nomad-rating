// Ratings (issue #30). A closed tournament is applied to the stored states; any correction, settings change,
// adjustment or birth-year fix replays the whole history from scratch in chronological order: tournaments by
// close time, league matches by confirmation time, RTTF transfers and admin adjustments at their own points.
// Singles and doubles are separate kinds; singles games of team meetings go to singles.

import { DEFAULT_RATING, finishTournament, isRatedResult, rateDoublesTournament, rateTournament, rttfToElo, startTournament } from '@nomad/engine'
import type { DoublesMatch, Entrant, RatedMatch, RatingParams, RatingState, TournamentResult } from '@nomad/engine'
import { START_LEVELS, levelKey } from '@nomad/shared'
import type { StartLevel } from '@nomad/shared'
import { sql } from 'kysely'
import type { Kysely, Transaction } from 'kysely'
import { json } from '../db/index.ts'
import type { Database, RatingSource, RatingStateJson } from '../db/types.ts'

type Exec = Kysely<Database> | Transaction<Database>
type Trx = Transaction<Database>
type Kind = 'singles' | 'doubles'
type States = Map<number, RatingStateJson>
type KindStates = Record<Kind, States>

const FINISHED = ['finished', 'finished_early'] as const
const KINDS: Kind[] = ['singles', 'doubles']

export async function ratingParams(exec: Exec): Promise<RatingParams> {
  const row = await exec.selectFrom('platform_settings').select('value').where('key', '=', 'rating').executeTakeFirst()
  return { ...DEFAULT_RATING, ...((row?.value as Partial<RatingParams> | undefined) ?? {}) }
}

export type LevelRatings = Record<StartLevel, number>

export async function levelRatings(exec: Exec): Promise<LevelRatings> {
  const row = await exec.selectFrom('platform_settings').select('value').where('key', '=', 'levels').executeTakeFirst()
  return { ...START_LEVELS, ...((row?.value as Partial<LevelRatings> | undefined) ?? {}) }
}

export const startRatingOf = (levels: LevelRatings, startLevel: number): number => levels[levelKey(startLevel)] ?? startLevel

/** A tournament changes ratings only if it is marked rated, the club is verified and enough players got a place. */
export async function isRatingTournament(exec: Exec, tournamentId: number, params?: RatingParams): Promise<boolean> {
  const t = await exec.selectFrom('tournaments as t').innerJoin('clubs as c', 'c.id', 't.club_id').select(['t.is_rated', 'c.status']).where('t.id', '=', tournamentId).executeTakeFirstOrThrow()
  const players = await exec.selectFrom('entries').select((eb) => eb.fn.countAll<number>().as('n')).where('tournament_id', '=', tournamentId).where('final_place', 'is not', null).executeTakeFirstOrThrow()
  return t.is_rated && t.status === 'active' && Number(players.n) >= (params ?? (await ratingParams(exec))).minParticipants
}

// --- States -----------------------------------------------------------------------------------------------

const freshState = (rating: number | null, source: RatingSource | null): RatingStateJson => ({
  rating,
  source,
  rated_matches: 0,
  return_left: 0,
  tournaments: 0,
  matches: 0,
  wins: 0,
  max_rating: rating,
  calibration: {},
  last_rated_at: null,
})

type PlayerInfo = { startLevel: number; byClub: boolean; birthYear: number | null }

const engineState = (s: RatingStateJson): RatingState => ({
  rating: s.rating,
  officialMatches: s.rated_matches,
  returnLeft: s.return_left ?? 0,
  lastEventAt: s.last_rated_at,
  calibration: s.calibration.level != null ? { level: s.calibration.level, tournaments: s.calibration.tournaments ?? 0, bestWin: s.calibration.bestWin ?? null, worstLoss: s.calibration.worstLoss ?? null } : null,
})

const fromEngine = (prev: RatingStateJson, e: RatingState): RatingStateJson => ({
  ...prev,
  rating: e.rating,
  rated_matches: e.officialMatches,
  return_left: e.returnLeft,
  last_rated_at: e.lastEventAt,
  calibration: e.calibration ? { ...e.calibration } : {},
})

const rowToState = (r: { rating: number | null; source: RatingSource | null; rated_matches: number; return_left: number; tournaments: number; matches: number; wins: number; max_rating: number | null; calibration: RatingStateJson['calibration']; last_rated_at: Date | null }): RatingStateJson => ({
  rating: r.rating,
  source: r.source,
  rated_matches: r.rated_matches,
  return_left: r.return_left,
  tournaments: r.tournaments,
  matches: r.matches,
  wins: r.wins,
  max_rating: r.max_rating,
  calibration: r.calibration ?? {},
  last_rated_at: r.last_rated_at ? r.last_rated_at.toISOString() : null,
})

/** Everything a replay or a closing tournament needs, loaded once. */
type Ctx = {
  trx: Exec
  params: RatingParams
  levels: LevelRatings
  players: Map<number, PlayerInfo>
  states: KindStates
  /** Full replay: missing states are always fresh, never read from the table. */
  replay: boolean
  legacy: Set<string>
}

async function loadPlayers(ctx: Ctx, ids: number[]): Promise<void> {
  const missing = [...new Set(ids)].filter((id) => !ctx.players.has(id))
  if (!missing.length) return
  const rows = await ctx.trx.selectFrom('players').select(['id', 'start_level', 'level_by_club', 'birth_year']).where('id', 'in', missing).execute()
  for (const p of rows) ctx.players.set(p.id, { startLevel: p.start_level, byClub: p.level_by_club, birthYear: p.birth_year })
}

function startState(ctx: Ctx, id: number): RatingStateJson {
  const p = ctx.players.get(id)
  const rating = startRatingOf(ctx.levels, p?.startLevel ?? START_LEVELS.amateur)
  const s = freshState(rating, p?.byClub ? 'club_level' : 'level')
  return ctx.legacy.has(`${id}:singles`) ? { ...s, rating: null, source: 'calibration', calibration: { level: rating, tournaments: 0, bestWin: null, worstLoss: null } } : s
}

/** Makes sure every id has a state of `kind`; a doubles state starts from the current singles rating. */
async function ensureStates(ctx: Ctx, kind: Kind, ids: number[]): Promise<void> {
  const into = ctx.states[kind]
  const missing = [...new Set(ids)].filter((id) => !into.has(id))
  if (!missing.length) return
  await loadPlayers(ctx, missing)
  if (!ctx.replay) {
    const rows = await ctx.trx.selectFrom('player_ratings').selectAll().where('kind', '=', kind).where('player_id', 'in', missing).execute()
    for (const r of rows) if (r.rating != null || r.calibration?.level != null) into.set(r.player_id, rowToState(r))
  }
  const rest = missing.filter((id) => !into.has(id))
  if (!rest.length) return
  if (kind === 'singles') {
    for (const id of rest) into.set(id, startState(ctx, id))
    return
  }
  await ensureStates(ctx, 'singles', rest)
  for (const id of rest) {
    const single = ctx.states.singles.get(id)!
    const rating = single.rating ?? single.calibration.level ?? startRatingOf(ctx.levels, ctx.players.get(id)?.startLevel ?? START_LEVELS.amateur)
    const s = freshState(rating, single.source)
    into.set(id, ctx.legacy.has(`${id}:doubles`) ? { ...s, rating: null, source: 'calibration', calibration: { level: rating, tournaments: 0, bestWin: null, worstLoss: null } } : s)
  }
}

async function saveStates(exec: Exec, kind: Kind, states: States): Promise<void> {
  const now = new Date()
  const rows = [...states].map(([player_id, s]) => ({
    player_id,
    kind,
    rating: s.rating,
    source: s.source,
    rated_matches: s.rated_matches,
    return_left: s.return_left ?? 0,
    tournaments: s.tournaments,
    matches: s.matches,
    wins: s.wins,
    max_rating: s.max_rating,
    calibration: json(s.calibration),
    last_rated_at: s.last_rated_at,
    updated_at: now,
  }))
  for (let i = 0; i < rows.length; i += 2000) {
    await exec
      .insertInto('player_ratings')
      .values(rows.slice(i, i + 2000))
      .onConflict((oc) =>
        oc.columns(['player_id', 'kind']).doUpdateSet((eb) => ({
          rating: eb.ref('excluded.rating'),
          source: eb.ref('excluded.source'),
          rated_matches: eb.ref('excluded.rated_matches'),
          return_left: eb.ref('excluded.return_left'),
          tournaments: eb.ref('excluded.tournaments'),
          matches: eb.ref('excluded.matches'),
          wins: eb.ref('excluded.wins'),
          max_rating: eb.ref('excluded.max_rating'),
          calibration: eb.ref('excluded.calibration'),
          last_rated_at: eb.ref('excluded.last_rated_at'),
          updated_at: eb.ref('excluded.updated_at'),
        })),
      )
      .execute()
  }
}

async function insertChunked<T extends 'rating_events' | 'rating_snapshots'>(exec: Exec, table: T, rows: unknown[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 2000) await exec.insertInto(table).values(rows.slice(i, i + 2000) as never).execute()
}

async function newCtx(trx: Exec, replay: boolean): Promise<Ctx> {
  const [params, levels, legacy] = await Promise.all([ratingParams(trx), levelRatings(trx), trx.selectFrom('rating_legacy_calibration').select(['player_id', 'kind']).execute()])
  return { trx, params, levels, players: new Map(), states: { singles: new Map(), doubles: new Map() }, replay, legacy: new Set(legacy.map((l) => `${l.player_id}:${l.kind}`)) }
}

/** Frozen entrants of `kind` for the given players at `at` (preliminary deltas and «Мой K» use it too). */
export async function entrantsAt(trx: Exec, kind: Kind, playerIds: number[], at: Date): Promise<Map<number, Entrant>> {
  const ctx = await newCtx(trx, false)
  await ensureStates(ctx, kind, playerIds)
  return new Map(playerIds.map((id) => [id, startTournament(engineState(ctx.states[kind].get(id)!), at, ctx.players.get(id)?.birthYear ?? null, ctx.params).entrant]))
}

// --- One tournament ---------------------------------------------------------------------------------------

type Played = { id: number; a: number[]; b: number[]; winnerA: boolean; rated: boolean; walkover: boolean }
type Plan = { participants: Map<number, number | null>; matches: Played[] }

async function tournamentPlan(exec: Exec, tournamentId: number, type: 'singles' | 'doubles' | 'team', rated: boolean): Promise<Record<Kind, Plan>> {
  const entries = await exec.selectFrom('entries as e').select(['e.id', 'e.player_id', 'e.roster', 'e.final_place']).where('e.tournament_id', '=', tournamentId).where('e.final_place', 'is not', null).execute()
  const members = (e: (typeof entries)[number]) => (type === 'singles' ? [e.player_id] : (e.roster ?? [e.player_id]))
  const placeOf = new Map<number, number | null>()
  for (const e of entries) for (const p of members(e)) placeOf.set(p, e.final_place)
  const byEntry = new Map(entries.map((e) => [e.id, members(e)]))
  const out: Record<Kind, Plan> = { singles: { participants: new Map(), matches: [] }, doubles: { participants: new Map(), matches: [] } }
  const add = (kind: Kind, m: Played) => {
    out[kind].matches.push(m)
    for (const p of [...m.a, ...m.b]) out[kind].participants.set(p, placeOf.get(p) ?? null)
  }
  const matches = await exec
    .selectFrom('matches')
    .select(['id', 'home_entry_id', 'away_entry_id', 'winner_entry_id', 'is_rated', 'result_type'])
    .where('tournament_id', '=', tournamentId)
    .where('status', 'in', ['finished', 'retired', 'walkover'])
    .execute()
  if (type === 'team') {
    const games = matches.length ? await exec.selectFrom('meeting_games').selectAll().where('match_id', 'in', matches.map((m) => m.id)).where('status', '=', 'finished').execute() : []
    for (const g of games) add(g.kind, { id: g.id, a: g.home_players, b: g.away_players, winnerA: g.winner === 'home', rated, walkover: false })
    return out
  }
  const kind: Kind = type === 'doubles' ? 'doubles' : 'singles'
  for (const e of entries) for (const p of byEntry.get(e.id)!) out[kind].participants.set(p, e.final_place)
  for (const m of matches) {
    if (m.home_entry_id == null || m.away_entry_id == null || m.result_type === 'bye') continue
    const a = byEntry.get(m.home_entry_id)
    const b = byEntry.get(m.away_entry_id)
    if (!a || !b || (kind === 'doubles' && (a.length !== 2 || b.length !== 2))) continue
    add(kind, { id: m.id, a, b, winnerA: m.winner_entry_id === m.home_entry_id, rated: rated && m.is_rated && isRatedResult(m.result_type), walkover: m.result_type === 'walkover' })
  }
  return out
}

async function rateKind(ctx: Ctx, tournamentId: number, kind: Kind, plan: Plan, t: { at: Date; startsAt: Date; rated: boolean }): Promise<void> {
  if (!plan.participants.size) return
  const ids = [...plan.participants.keys()]
  await ensureStates(ctx, kind, ids)
  const states = ctx.states[kind]
  const entrants = new Map<string, Entrant>()
  const started = new Map<number, RatingState>()
  for (const id of ids) {
    const s = startTournament(engineState(states.get(id)!), t.startsAt, ctx.players.get(id)?.birthYear ?? null, ctx.params)
    started.set(id, s.state)
    entrants.set(String(id), s.entrant)
  }
  let results: Map<string, TournamentResult>
  if (kind === 'singles') {
    const list: RatedMatch[] = plan.matches.map((m) => ({ id: String(m.id), a: String(m.a[0]), b: String(m.b[0]), winner: m.winnerA ? 'a' : 'b', rated: m.rated }))
    results = rateTournament(entrants, list, ctx.params)
  } else {
    const list: DoublesMatch[] = plan.matches.map((m) => ({ id: String(m.id), a: [String(m.a[0]), String(m.a[1])], b: [String(m.b[0]), String(m.b[1])], winner: m.winnerA ? 'a' : 'b', rated: m.rated }))
    results = rateDoublesTournament(entrants, list, ctx.params)
  }

  const stats = new Map<number, { matches: number; wins: number }>()
  for (const m of plan.matches) {
    if (m.walkover) continue
    for (const [side, won] of [[m.a, m.winnerA], [m.b, !m.winnerA]] as const)
      for (const pid of side) {
        const s = stats.get(pid) ?? { matches: 0, wins: 0 }
        s.matches++
        if (won) s.wins++
        stats.set(pid, s)
      }
  }
  // Events of meeting games point at the parent match.
  const matchIds = new Map<number, number>()
  if (plan.matches.length) {
    const own = new Set((await ctx.trx.selectFrom('matches').select('id').where('tournament_id', '=', tournamentId).execute()).map((m) => m.id))
    const games = await ctx.trx.selectFrom('meeting_games').select(['id', 'match_id']).where('id', 'in', plan.matches.map((m) => m.id)).execute()
    for (const m of plan.matches) matchIds.set(m.id, own.has(m.id) ? m.id : (games.find((g) => g.id === m.id)?.match_id ?? m.id))
  }

  const events = []
  const snapshots = []
  for (const [playerId, place] of plan.participants) {
    const stored = states.get(playerId)!
    const result = results.get(String(playerId))
    const done = finishTournament(started.get(playerId)!, result, t.at, ctx.params)
    const s = stats.get(playerId) ?? { matches: 0, wins: 0 }
    const after: RatingStateJson = {
      ...fromEngine(stored, done.state),
      tournaments: stored.tournaments + 1,
      matches: stored.matches + s.matches,
      wins: stored.wins + s.wins,
      max_rating: Math.max(stored.max_rating ?? 0, done.state.rating ?? 0) || null,
    }
    const entrant = entrants.get(String(playerId))!
    for (const ev of result?.events ?? []) {
      events.push({
        tournament_id: tournamentId,
        match_id: matchIds.get(Number(ev.matchId)) ?? Number(ev.matchId),
        player_id: playerId,
        opponent_id: Number(ev.opponentId),
        kind,
        rating_before: ev.ratingBefore,
        opponent_rating: Math.round(ev.opponentRating),
        expected: ev.expected,
        k: ev.k,
        score: ev.score,
        delta: ev.delta,
        created_at: t.at,
      })
    }
    snapshots.push({
      player_id: playerId,
      kind,
      tournament_id: tournamentId,
      rating_before: stored.rating,
      rating_after: after.rating,
      delta: done.delta,
      place,
      matches: s.matches,
      wins: s.wins,
      calibrated: stored.calibration.level != null && (result?.ratedMatches ?? 0) > 0,
      at: t.at,
      state_before: json({ ...stored, k: entrant.k, k_parts: entrant.parts }),
      state_after: json(after),
    })
    states.set(playerId, after)
  }
  await insertChunked(ctx.trx, 'rating_events', events)
  await insertChunked(ctx.trx, 'rating_snapshots', snapshots)
}

async function rateInto(ctx: Ctx, tournamentId: number): Promise<Kind[]> {
  const t = await ctx.trx.selectFrom('tournaments').select(['finished_at', 'starts_at', 'type']).where('id', '=', tournamentId).executeTakeFirstOrThrow()
  const rated = await isRatingTournament(ctx.trx, tournamentId, ctx.params)
  const plans = await tournamentPlan(ctx.trx, tournamentId, t.type, rated)
  const at = t.finished_at ?? t.starts_at
  const touched: Kind[] = []
  for (const kind of KINDS)
    if (plans[kind].participants.size) {
      await rateKind(ctx, tournamentId, kind, plans[kind], { at, startsAt: t.starts_at, rated })
      touched.push(kind)
    }
  return touched
}

/** Called when a tournament closes. */
export async function applyTournamentRatings(trx: Trx, tournamentId: number): Promise<void> {
  const ctx = await newCtx(trx, false)
  const touched = await rateInto(ctx, tournamentId)
  // Only kinds rated here are written (singles states loaded to seed doubles stay untouched).
  for (const kind of touched) await saveStates(trx, kind, ctx.states[kind])
}

// --- League matches ---------------------------------------------------------------------------------------

async function rateFixtureInto(ctx: Ctx, home: number, away: number, homeWon: boolean, at: Date): Promise<{ home: number; away: number }> {
  await ensureStates(ctx, 'singles', [home, away])
  const states = ctx.states.singles
  const started = new Map<number, RatingState>()
  const entrants = new Map<string, Entrant>()
  for (const id of [home, away]) {
    const s = startTournament(engineState(states.get(id)!), at, ctx.players.get(id)?.birthYear ?? null, ctx.params)
    started.set(id, s.state)
    entrants.set(String(id), s.entrant)
  }
  const results = rateTournament(entrants, [{ id: 'f', a: String(home), b: String(away), winner: homeWon ? 'a' : 'b', rated: true }], ctx.params)
  const deltas = { home: 0, away: 0 }
  for (const [id, won, side] of [[home, homeWon, 'home'], [away, !homeWon, 'away']] as const) {
    const stored = states.get(id)!
    const done = finishTournament(started.get(id)!, results.get(String(id)), at, ctx.params)
    states.set(id, { ...fromEngine(stored, done.state), matches: stored.matches + 1, wins: stored.wins + (won ? 1 : 0), max_rating: Math.max(stored.max_rating ?? 0, done.state.rating ?? 0) || null })
    deltas[side] = done.delta
  }
  return deltas
}

/** A confirmed league match of a verified club, rated on the current states; rounded per match. */
export async function applyLeagueFixtureRating(trx: Trx, homePlayerId: number, awayPlayerId: number, homeWon: boolean, at = new Date()): Promise<{ home: number; away: number }> {
  const ctx = await newCtx(trx, false)
  const deltas = await rateFixtureInto(ctx, homePlayerId, awayPlayerId, homeWon, at)
  await saveStates(trx, 'singles', ctx.states.singles)
  return deltas
}

// --- Start rating outside tournaments ---------------------------------------------------------------------

/**
 * Keeps the stored singles rating equal to the start rating while the player has no rated match and no RTTF
 * transfer (spec 5.2): called after registration, level changes and club assignments.
 */
export async function syncStartRating(trx: Exec, playerId: number): Promise<void> {
  const [p, levels, row] = await Promise.all([
    trx.selectFrom('players').select(['start_level', 'level_by_club']).where('id', '=', playerId).executeTakeFirstOrThrow(),
    levelRatings(trx),
    trx.selectFrom('player_ratings').select(['rated_matches', 'source']).where('player_id', '=', playerId).where('kind', '=', 'singles').executeTakeFirst(),
  ])
  if (row && (row.rated_matches > 0 || row.source === 'rttf' || row.source === 'admin' || row.source === 'calibration')) return
  const rating = startRatingOf(levels, p.start_level)
  const source = p.level_by_club ? 'club_level' : 'level'
  await trx
    .insertInto('player_ratings')
    .values({ player_id: playerId, kind: 'singles', rating, source, max_rating: rating })
    .onConflict((oc) => oc.columns(['player_id', 'kind']).doUpdateSet({ rating, source, max_rating: rating, updated_at: new Date() }))
    .execute()
}

/** True while the start level may still change: no rated match and no RTTF transfer (spec 5.4). */
export async function startLevelOpen(exec: Exec, playerId: number): Promise<boolean> {
  const row = await exec.selectFrom('player_ratings').select(['rated_matches', 'source']).where('player_id', '=', playerId).where('kind', '=', 'singles').executeTakeFirst()
  return !row || (row.rated_matches === 0 && row.source !== 'rttf' && row.source !== 'admin' && row.source !== 'calibration')
}

// --- Full replay ------------------------------------------------------------------------------------------

type Step =
  | { at: Date; order: number; id: number; kind: 'rttf'; playerId: number; rttf: number }
  | { at: Date; order: number; id: number; kind: 'adjustment'; playerId: number; ratingKind: Kind; rating: number }
  | { at: Date; order: number; id: number; kind: 'tournament' }
  | { at: Date; order: number; id: number; kind: 'fixture'; home: number; away: number; homeWon: boolean }

async function timeline(trx: Exec): Promise<Step[]> {
  const tournaments = await trx.selectFrom('tournaments').select(['id', 'finished_at', 'starts_at']).where('status', 'in', [...FINISHED]).execute()
  const tAt = new Map(tournaments.map((t) => [t.id, t.finished_at ?? t.starts_at]))
  const [adjustments, fixtures, transfers] = await Promise.all([
    trx.selectFrom('rating_adjustments').select(['id', 'player_id', 'kind', 'rating_after', 'from_tournament_id', 'created_at']).execute(),
    trx
      .selectFrom('league_fixtures as f')
      .innerJoin('league_seasons as s', 's.id', 'f.season_id')
      .innerJoin('leagues as l', 'l.id', 's.league_id')
      .innerJoin('clubs as c', 'c.id', 'l.club_id')
      .innerJoin('league_participants as hp', 'hp.id', 'f.home_participant')
      .innerJoin('league_participants as ap', 'ap.id', 'f.away_participant')
      .select(['f.id', 'f.sets_home', 'f.sets_away', 'f.rated_at', 'f.starts_at', 'f.created_at', 'hp.player_id as home', 'ap.player_id as away'])
      .where('f.status', '=', 'confirmed')
      .where('f.technical', 'is', null)
      .where('f.sets_home', 'is not', null)
      .where('c.status', '=', 'active')
      .execute(),
    trx
      .selectFrom('rttf_profiles as r')
      .select(['r.player_id', 'r.rating', (eb) => eb.selectFrom('rttf_claims as c').select((x) => x.fn.max(sql<Date>`coalesce(c.resolved_at, c.created_at)`).as('at')).whereRef('c.player_id', '=', 'r.player_id').where('c.status', '=', 'approved').as('at')])
      .where('r.player_id', 'is not', null)
      .execute(),
  ])
  const steps: Step[] = []
  for (const t of tournaments) steps.push({ at: tAt.get(t.id)!, order: 2, id: t.id, kind: 'tournament' })
  for (const f of fixtures) if (f.home && f.away) steps.push({ at: f.rated_at ?? f.starts_at ?? f.created_at, order: 2, id: f.id, kind: 'fixture', home: f.home, away: f.away, homeWon: f.sets_home! > f.sets_away! })
  // A transfer without a claim record dates back to the start of history.
  for (const r of transfers) steps.push({ at: r.at ? new Date(r.at) : new Date(0), order: 1, id: r.player_id!, kind: 'rttf', playerId: r.player_id!, rttf: r.rating })
  // An adjustment «from tournament X» applies right before X; otherwise at its own date.
  for (const a of adjustments) {
    const before = a.from_tournament_id != null ? tAt.get(a.from_tournament_id) : undefined
    steps.push({ at: before ?? a.created_at, order: before ? 0 : 1, id: a.id, kind: 'adjustment', playerId: a.player_id, ratingKind: a.kind, rating: a.rating_after })
  }
  return steps.sort((a, b) => a.at.getTime() - b.at.getTime() || a.order - b.order || a.id - b.id)
}

export type ReplayResult = { tournaments: number; fixtures: number; players: number }

/**
 * Rebuilds every rating from scratch with the current settings. Runs in the caller's transaction, so readers
 * keep seeing the previous ratings until it commits.
 */
export async function recalculateAll(trx: Trx): Promise<ReplayResult> {
  const ctx = await newCtx(trx, true)
  const all = await trx.selectFrom('players').select(['id', 'start_level', 'level_by_club', 'birth_year']).execute()
  for (const p of all) ctx.players.set(p.id, { startLevel: p.start_level, byClub: p.level_by_club, birthYear: p.birth_year })
  const steps = await timeline(trx)
  await trx.deleteFrom('rating_events').execute()
  await trx.deleteFrom('rating_snapshots').execute()
  const result: ReplayResult = { tournaments: 0, fixtures: 0, players: 0 }
  const fixtureDeltas: { id: number; home: number; away: number }[] = []
  for (const step of steps) {
    if (step.kind === 'tournament') {
      await rateInto(ctx, step.id)
      result.tournaments++
    } else if (step.kind === 'fixture') {
      fixtureDeltas.push({ id: step.id, ...(await rateFixtureInto(ctx, step.home, step.away, step.homeWon, step.at)) })
      result.fixtures++
    } else {
      const kind = step.kind === 'adjustment' ? step.ratingKind : 'singles'
      if (!ctx.players.has(step.playerId)) continue
      await ensureStates(ctx, kind, [step.playerId])
      const s = ctx.states[kind].get(step.playerId)!
      const rating = step.kind === 'rttf' ? rttfToElo(step.rttf, ctx.params) : step.rating
      ctx.states[kind].set(step.playerId, { ...s, rating, source: step.kind === 'rttf' ? 'rttf' : 'admin', calibration: {}, max_rating: Math.max(s.max_rating ?? 0, rating) })
    }
  }
  // Players who never played keep their start rating (spec 5: a rating from day one).
  await ensureStates(ctx, 'singles', all.map((p) => p.id))
  await trx.deleteFrom('player_ratings').execute()
  for (const kind of KINDS) await saveStates(trx, kind, ctx.states[kind])
  for (const f of fixtureDeltas) await trx.updateTable('league_fixtures').set({ rating_home: f.home, rating_away: f.away }).where('id', '=', f.id).execute()
  result.players = ctx.states.singles.size
  return result
}

