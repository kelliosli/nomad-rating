import { describe, expect, it } from 'vitest'
import { DEFAULT_RATING, finishTournament, initialState, isRatedResult, kFactor, rateTournament, rttfToElo, startTournament } from './elo.ts'
import type { Entrant, RatedMatch, RatingState } from './elo.ts'
import { rateDoublesTournament } from './doubles.ts'

const AT = new Date('2026-12-10T10:00:00Z')
const YEAR = 2026

const state = (rating: number, officialMatches = 100, extra: Partial<RatingState> = {}): RatingState => ({ ...initialState(rating), officialMatches, lastEventAt: '2026-11-01T10:00:00Z', ...extra })

/** Plays one tournament of `self` against fixed opponents (K 24 adults with experience) and returns the outcome. */
function play(self: RatingState, age: number, opponents: [number, 0 | 1][], at = AT) {
  const start = startTournament(self, at, YEAR - age)
  const entrants = new Map<string, Entrant>([['me', start.entrant]])
  const matches: RatedMatch[] = opponents.map(([rating, score], i) => {
    entrants.set(`o${i}`, startTournament(state(rating), at, 1980).entrant)
    return { id: String(i), a: 'me', b: `o${i}`, winner: score ? 'a' : 'b', rated: true }
  })
  const results = rateTournament(entrants, matches)
  return { k: start.entrant.k, ...finishTournament(start.state, results.get('me'), at), results }
}

describe('rating examples (spec 12)', () => {
  it('1: adult with experience', () => {
    const r = play(state(1600), 25, [[1650, 1], [1550, 1], [1700, 0]])
    expect(r.k).toBe(24)
    expect(r.delta).toBe(15)
    expect(r.state.rating).toBe(1615)
  })
  it('2: teenager novice', () => {
    const r = play(state(1200, 12), 15, [[1300, 1], [1250, 1], [1150, 1], [1400, 0]])
    expect(r.k).toBe(40)
    expect(r.state.rating).toBe(1256)
  })
  it('3: RTTF transfer', () => {
    const r = play(initialState(rttfToElo(600)), 30, [[1600, 0], [1500, 0]])
    expect(r.k).toBe(32)
    expect(r.delta).toBe(-34)
    expect(r.state.rating).toBe(1536)
  })
  it('4: return after a year', () => {
    const r = play(state(1800, 80, { lastEventAt: '2025-11-01T10:00:00Z' }), 40, [[1900, 1]])
    expect(r.k).toBe(28)
    expect(r.state.rating).toBe(1818)
    expect(r.state.returnLeft).toBe(14)
  })
  it('5: novice with a chosen level', () => {
    expect(play(initialState(1200), 30, [[1300, 1], [1100, 1], [1250, 1]]).state.rating).toBe(1250)
  })
  it('6: doubles with per-partner K', () => {
    const e = (rating: number, k: number): Entrant => ({ rating, k, parts: { base: k, youth: 0, junior: 0, novice: 0, comeback: 0 }, calibrating: false })
    const entrants = new Map([['a', e(1500, 32)], ['b', e(1700, 24)], ['c', e(1650, 24)], ['d', e(1750, 24)]])
    const r = rateDoublesTournament(entrants, [{ id: '1', a: ['a', 'b'], b: ['c', 'd'], winner: 'a', rated: true }])
    expect(finishTournament(initialState(1500), r.get('a'), AT).delta).toBe(20)
    expect(finishTournament(initialState(1700), r.get('b'), AT).delta).toBe(15)
  })
  it('7: young «Сильный разрядник (2000)»', () => {
    const r = play(initialState(2000), 19, [[2100, 1], [1900, 0], [2000, 1]])
    expect(r.k).toBe(36)
    expect(r.state.rating).toBe(2018)
  })
  it('8 and 9: legacy calibration — opponents change against the level, the result comes after the third tournament', () => {
    let cal: RatingState = { ...initialState(1200), rating: null, calibration: { level: 1200, tournaments: 0, bestWin: null, worstLoss: null } }
    const games: [number, 0 | 1][][] = [[[1500, 0]], [[1500, 1], [1600, 0]], [[1700, 1], [1400, 0]]]
    games.forEach((list, i) => {
      const start = startTournament(cal, AT, 1990)
      const entrants = new Map<string, Entrant>([['cal', start.entrant]])
      const matches: RatedMatch[] = list.map(([rating, score], j) => {
        entrants.set(`o${j}`, startTournament(state(rating), AT, 1980).entrant)
        return { id: String(j), a: 'cal', b: `o${j}`, winner: score ? 'a' : 'b', rated: true }
      })
      const results = rateTournament(entrants, matches)
      if (i === 0) expect(finishTournament(state(1500), results.get('o0'), AT).state.rating).toBe(1504)
      const done = finishTournament(start.state, results.get('cal'), AT)
      expect(done.delta).toBe(0)
      expect(done.calibrated).toBe(i === 2 ? 1550 : null)
      cal = done.state
    })
    expect(cal.rating).toBe(1550)
    expect(cal.officialMatches).toBe(5)
  })
})

describe('RTTF transfer 1.65 · RTTF + 580', () => {
  it.each([
    [0, 580],
    [200, 910],
    [300, 1075],
    [450, 1323],
    [500, 1405],
    [600, 1570],
    [700, 1735],
    [980, 2197],
    [1100, 2395],
  ])('%i → %i', (rttf, nomad) => expect(rttfToElo(rttf)).toBe(nomad))
})

describe('K boundaries', () => {
  const k = (age: number | null, officialMatches = 50, returnLeft = 0) => kFactor({ age, officialMatches, returnLeft }).k
  it('age exactly 21 and 16', () => {
    expect([k(20), k(21), k(15), k(16)]).toEqual([28, 24, 32, 28])
  })
  it('19th and 20th match', () => {
    expect([k(30, 19), k(30, 20)]).toEqual([32, 24])
  })
  it('maximum 44', () => {
    expect(k(14, 0, 3)).toBe(44)
  })
  it('break of 364 and 365 days', () => {
    const at = new Date('2026-12-10T10:00:00Z')
    expect(startTournament(state(1500, 50, { lastEventAt: '2025-12-11T10:00:00Z' }), at, 1980).entrant.k).toBe(24)
    expect(startTournament(state(1500, 50, { lastEventAt: '2025-12-10T10:00:00Z' }), at, 1980).entrant.k).toBe(28)
    expect(startTournament(initialState(1500), at, 1980).state.returnLeft).toBe(0)
  })
  it('return remainder 15, 1 and 0', () => {
    const after = (returnLeft: number, matches: number) => finishTournament(state(1500, 50, { returnLeft }), { events: [], sum: 0, ratedMatches: matches, bestWin: null, worstLoss: null }, AT).state.returnLeft
    expect([after(15, 1), after(1, 6), after(0, 3)]).toEqual([14, 0, 0])
  })
})

describe('tournament rules', () => {
  it('a rating never goes below 100', () => {
    expect(play(state(110), 40, [[400, 0], [400, 0], [400, 0]]).state.rating).toBe(DEFAULT_RATING.floor)
  })
  it('does not depend on match order and rounds once', () => {
    const order = (m: [number, 0 | 1][]) => play(state(1600), 25, m).delta
    expect(order([[1650, 1], [1550, 1], [1700, 0]])).toBe(order([[1700, 0], [1550, 1], [1650, 1]]))
  })
  it('walkovers, byes and retirements never count', () => {
    expect(['normal', null, 'walkover', 'bye', 'retired'].map((t) => isRatedResult(t as 'normal'))).toEqual([true, true, false, false, false])
  })
})
