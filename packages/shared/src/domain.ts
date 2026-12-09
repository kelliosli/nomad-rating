// Shared domain vocabulary used by the API, the engine and the web app.

export const LOCALES = ['ru', 'kk', 'en'] as const
export type Locale = (typeof LOCALES)[number]

export const GENDERS = ['m', 'f'] as const
export type Gender = (typeof GENDERS)[number]

export const HANDS = ['right', 'left'] as const
export type Hand = (typeof HANDS)[number]

export const TOURNAMENT_TYPES = ['singles', 'doubles', 'team'] as const
export type TournamentType = (typeof TOURNAMENT_TYPES)[number]

export const RATING_KINDS = ['singles', 'doubles'] as const
export type RatingKind = (typeof RATING_KINDS)[number]

/**
 * Start levels (rating spec 5.1). The number is the level id stored in `players.start_level`; the starting rating
 * of each level comes from the «levels» platform setting. Levels above 1600 are assigned by a club only.
 */
export const START_LEVELS = {
  novice: 800,
  amateur: 1000,
  experienced: 1200,
  advanced: 1400,
  ranked: 1600,
  strong1800: 1800,
  strong2000: 2000,
  strong2200: 2200,
} as const
export type StartLevel = keyof typeof START_LEVELS
export const SELF_LEVELS = ['novice', 'amateur', 'experienced', 'advanced', 'ranked'] as const satisfies readonly StartLevel[]
export type SelfLevel = (typeof SELF_LEVELS)[number]
export const levelKey = (id: number): StartLevel => (Object.entries(START_LEVELS).find(([, n]) => n === id)?.[0] as StartLevel | undefined) ?? 'amateur'

/** Sports rank (разряд) a player may state in the profile; shown on the public profile only. */
export const SPORT_RANKS = ['msmk', 'ms', 'kms', 'r1', 'r2', 'r3', 'y1', 'y2', 'y3'] as const
export type SportRank = (typeof SPORT_RANKS)[number]

/** Club rights (spec 2). The organiser has all of them; a helper only the ticked ones. */
export const CLUB_RIGHTS = [
  'club', // Клуб и залы
  'tournaments', // Турниры, лиги, сезоны
  'conduct', // Проведение
  'score_fix', // Исправление счёта
  'players', // Игроки, импорт
  'bookings', // Брони
  'refunds', // Возвраты
  'finance', // Финансы (просмотр)
] as const
export type ClubRight = (typeof CLUB_RIGHTS)[number]
/** Rights that a helper can never receive. */
export const ORGANIZER_ONLY = ['requisites', 'payouts', 'helpers'] as const

export const RIGHT_TEMPLATES: Record<string, ClubRight[]> = {
  referee: ['conduct'],
  hall_admin: ['bookings', 'players'],
  tournament_manager: ['tournaments', 'conduct', 'score_fix', 'players'],
  accountant: ['finance'],
}

export type PlatformRole = 'user' | 'admin'
export type ClubRole = 'organizer' | 'helper'
