// Elo rating, rules of «ТЗ Nomad — новый рейтинг и стартовые уровни» (issue #30): a rating from day one,
// K = base + bonuses (age, fewer than 20 official matches, return after a break), no tournament coefficient,
// ratings and K frozen at the start of a tournament, the tournament sum rounded once, floor 100.
// Calibration survives only to replay history of players who calibrated under the old rules (spec 7.4).

export type RatingParams = {
  divisor: number
  kBase: number
  youthBonus: number
  youthAge: number
  juniorBonus: number
  juniorAge: number
  noviceBonus: number
  noviceMatches: number
  returnBonus: number
  returnMatches: number
  breakDays: number
  floor: number
  rttfA: number
  rttfB: number
  minParticipants: number
  correctionHours: number
  inactiveDays: number
}

export const DEFAULT_RATING: RatingParams = {
  divisor: 400,
  kBase: 24,
  youthBonus: 4,
  youthAge: 21,
  juniorBonus: 4,
  juniorAge: 16,
  noviceBonus: 8,
  noviceMatches: 20,
  returnBonus: 4,
  returnMatches: 15,
  breakDays: 365,
  floor: 100,
  rttfA: 1.65,
  rttfB: 580,
  minParticipants: 4,
  correctionHours: 72,
  inactiveDays: 365,
}

/** Legacy calibration segment (spec 7.4): first 3 rated tournaments of a player who calibrated under the old rules. */
export const LEGACY_CALIBRATION_TOURNAMENTS = 3

export type CalibrationProgress = {
  level: number
  tournaments: number
  bestWin: number | null
  worstLoss: number | null
}

export type RatingState = {
  /** null only inside a legacy calibration segment. */
  rating: number | null
  officialMatches: number
  /** Matches left with the return bonus after a break. */
  returnLeft: number
  lastEventAt: string | null
  calibration: CalibrationProgress | null
}

export const initialState = (rating: number): RatingState => ({ rating, officialMatches: 0, returnLeft: 0, lastEventAt: null, calibration: null })

/** Half rounds up (spec 6.1); the epsilon step keeps 1.65 · 450 + 580 = 1322.5 from landing on 1322.4999…. */
export const roundHalfUp = (x: number): number => Math.round(Math.round(x * 1e6) / 1e6)

export const expectedScore = (ra: number, rb: number, divisor = DEFAULT_RATING.divisor): number => 1 / (1 + 10 ** ((rb - ra) / divisor))

export const rttfToElo = (rttf: number, params: Pick<RatingParams, 'rttfA' | 'rttfB' | 'floor'> = DEFAULT_RATING): number =>
  Math.max(params.floor, roundHalfUp(params.rttfA * rttf + params.rttfB))

export type KParts = { base: number; youth: number; junior: number; novice: number; comeback: number }
export type KInput = { age: number | null; officialMatches: number; returnLeft: number }

export function kFactor(p: KInput, params: RatingParams = DEFAULT_RATING): { k: number; parts: KParts } {
  const parts: KParts = {
    base: params.kBase,
    youth: p.age != null && p.age < params.youthAge ? params.youthBonus : 0,
    junior: p.age != null && p.age < params.juniorAge ? params.juniorBonus : 0,
    novice: p.officialMatches < params.noviceMatches ? params.noviceBonus : 0,
    comeback: p.returnLeft > 0 ? params.returnBonus : 0,
  }
  return { k: parts.base + parts.youth + parts.junior + parts.novice + parts.comeback, parts }
}

/** Age for K bonuses: year of the tournament start minus birth year (Almaty calendar year). */
export const ageAt = (birthYear: number | null, at: Date): number | null => (birthYear == null ? null : new Date(at.getTime() + 5 * 3600_000).getUTCFullYear() - birthYear)

const DAY = 86400_000

/** Whole days between the last rating event and the tournament start, compared on Almaty calendar dates. */
export const daysBetween = (from: string | Date, to: Date): number => {
  const day = (d: Date) => Math.floor((d.getTime() + 5 * 3600_000) / DAY)
  return day(to) - day(new Date(from))
}

export type Entrant = {
  /** Rating used for E (a calibrating player counts with his start level). */
  rating: number
  k: number
  parts: KParts
  calibrating: boolean
}

/**
 * State of a player at the start of a tournament: the break check sets the return bonus (spec 6.2), K is frozen.
 * `startRating` stands in when the state has no rating yet.
 */
export function startTournament(state: RatingState, at: Date, birthYear: number | null, params: RatingParams = DEFAULT_RATING): { state: RatingState; entrant: Entrant } {
  let s = state
  if (s.lastEventAt && daysBetween(s.lastEventAt, at) >= params.breakDays) s = { ...s, returnLeft: params.returnMatches }
  const { k, parts } = kFactor({ age: ageAt(birthYear, at), officialMatches: s.officialMatches, returnLeft: s.returnLeft }, params)
  const rating = s.calibration ? s.calibration.level : (s.rating ?? params.floor)
  return { state: s, entrant: { rating, k, parts, calibrating: s.calibration != null } }
}

export type RatedMatch = {
  id: string
  a: string
  b: string
  winner: 'a' | 'b'
  /** False for walkovers, byes, retirements, technical results and unrated tournaments. */
  rated: boolean
}

export type EloEvent = {
  matchId: string
  playerId: string
  opponentId: string
  ratingBefore: number
  opponentRating: number
  expected: number
  k: number
  score: 0 | 1
  delta: number
}

export type TournamentResult = {
  events: EloEvent[]
  /** Unrounded sum of K · (S − E). */
  sum: number
  ratedMatches: number
  bestWin: number | null
  worstLoss: number | null
}

const emptyResult = (): TournamentResult => ({ events: [], sum: 0, ratedMatches: 0, bestWin: null, worstLoss: null })

export function track(results: Map<string, TournamentResult>, id: string): TournamentResult {
  let r = results.get(id)
  if (!r) results.set(id, (r = emptyResult()))
  return r
}

export function noteCalibration(r: TournamentResult, opponentRating: number, won: boolean): void {
  if (won && (r.bestWin == null || opponentRating > r.bestWin)) r.bestWin = opponentRating
  if (!won && (r.worstLoss == null || opponentRating < r.worstLoss)) r.worstLoss = opponentRating
}

/** One tournament (or a single league match) on frozen entrants: the result does not depend on match order. */
export function rateTournament(entrants: ReadonlyMap<string, Entrant>, matches: readonly RatedMatch[], params: RatingParams = DEFAULT_RATING): Map<string, TournamentResult> {
  const results = new Map<string, TournamentResult>()
  const of = (id: string) => {
    const e = entrants.get(id)
    if (!e) throw new Error(`elo.unknown_player:${id}`)
    return e
  }
  for (const m of matches) {
    if (!m.rated) continue
    const ea = of(m.a)
    const eb = of(m.b)
    for (const [self, other, selfId, otherId, score] of [
      [ea, eb, m.a, m.b, m.winner === 'a' ? 1 : 0],
      [eb, ea, m.b, m.a, m.winner === 'b' ? 1 : 0],
    ] as const) {
      const r = track(results, selfId)
      r.ratedMatches++
      if (self.calibrating) {
        if (!other.calibrating) noteCalibration(r, other.rating, score === 1)
        continue
      }
      const expected = expectedScore(self.rating, other.rating, params.divisor)
      const delta = self.k * (score - expected)
      r.sum += delta
      r.events.push({ matchId: m.id, playerId: selfId, opponentId: otherId, ratingBefore: self.rating, opponentRating: other.rating, expected, k: self.k, score, delta })
    }
  }
  return results
}

/** R_start = (best win + worst loss) / 2; without wins: worst loss − 100; without losses: best win + 100 (old rules). */
export function calibratedRating(c: Pick<CalibrationProgress, 'bestWin' | 'worstLoss' | 'level'>, floor = DEFAULT_RATING.floor): number {
  let value: number
  if (c.bestWin != null && c.worstLoss != null) value = (c.bestWin + c.worstLoss) / 2
  else if (c.bestWin != null) value = c.bestWin + 100
  else if (c.worstLoss != null) value = c.worstLoss - 100
  else value = c.level
  return Math.max(floor, roundHalfUp(value))
}

/** State after the tournament closes: one rounding of the sum, counters, break remainder, legacy calibration step. */
export function finishTournament(state: RatingState, result: TournamentResult | undefined, at: Date, params: RatingParams = DEFAULT_RATING): { state: RatingState; delta: number; calibrated: number | null } {
  const n = result?.ratedMatches ?? 0
  const counters = {
    officialMatches: state.officialMatches + n,
    returnLeft: Math.max(0, state.returnLeft - n),
    lastEventAt: n > 0 ? at.toISOString() : state.lastEventAt,
  }
  if (state.calibration) {
    if (!n) return { state, delta: 0, calibrated: null }
    const c: CalibrationProgress = { ...state.calibration, tournaments: state.calibration.tournaments + 1 }
    if (result!.bestWin != null && (c.bestWin == null || result!.bestWin > c.bestWin)) c.bestWin = result!.bestWin
    if (result!.worstLoss != null && (c.worstLoss == null || result!.worstLoss < c.worstLoss)) c.worstLoss = result!.worstLoss
    if (c.tournaments < LEGACY_CALIBRATION_TOURNAMENTS) return { state: { ...state, ...counters, calibration: c }, delta: 0, calibrated: null }
    const rating = calibratedRating(c, params.floor)
    return { state: { ...state, ...counters, rating, calibration: null }, delta: 0, calibrated: rating }
  }
  const before = state.rating ?? params.floor
  const rating = Math.max(params.floor, before + roundHalfUp(result?.sum ?? 0))
  return { state: { ...state, ...counters, rating }, delta: rating - before, calibrated: null }
}

/** Preliminary change during a tournament («Предварительно +N»): same K, same single rounding. */
export const preliminaryDelta = (results: ReadonlyMap<string, TournamentResult>, playerId: string): number => roundHalfUp(results.get(playerId)?.sum ?? 0)

/** Walkovers, byes and retirements (at any moment) never count (spec 6.3). */
export const isRatedResult = (resultType: 'normal' | 'walkover' | 'retired' | 'bye' | null): boolean => resultType == null || resultType === 'normal'
