// Doubles Elo (spec 6.6): a separate rating per player, equal to his singles rating at the first doubles game.
// E uses the average of each pair; every partner changes with his own K.

import { DEFAULT_RATING, expectedScore, noteCalibration, track } from './elo.ts'
import type { Entrant, RatingParams, TournamentResult } from './elo.ts'

export type DoublesMatch = {
  id: string
  a: readonly [string, string]
  b: readonly [string, string]
  winner: 'a' | 'b'
  rated: boolean
}

export const pairRating = (a: number, b: number): number => (a + b) / 2

export function rateDoublesTournament(entrants: ReadonlyMap<string, Entrant>, matches: readonly DoublesMatch[], params: RatingParams = DEFAULT_RATING): Map<string, TournamentResult> {
  const results = new Map<string, TournamentResult>()
  const of = (id: string) => {
    const e = entrants.get(id)
    if (!e) throw new Error(`elo.unknown_player:${id}`)
    return e
  }
  for (const m of matches) {
    if (!m.rated) continue
    for (const [own, opp, won] of [
      [m.a, m.b, m.winner === 'a'],
      [m.b, m.a, m.winner === 'b'],
    ] as const) {
      const ownAvg = pairRating(of(own[0]).rating, of(own[1]).rating)
      const opps = opp.map(of)
      const oppAvg = pairRating(opps[0]!.rating, opps[1]!.rating)
      const score = won ? 1 : 0
      for (const id of own) {
        const self = of(id)
        const r = track(results, id)
        r.ratedMatches++
        if (self.calibrating) {
          if (!opps.some((o) => o.calibrating)) noteCalibration(r, oppAvg, won)
          continue
        }
        const expected = expectedScore(ownAvg, oppAvg, params.divisor)
        const delta = self.k * (score - expected)
        r.sum += delta
        r.events.push({ matchId: m.id, playerId: id, opponentId: opp[0], ratingBefore: self.rating, opponentRating: oppAvg, expected, k: self.k, score, delta })
      }
    }
  }
  return results
}
