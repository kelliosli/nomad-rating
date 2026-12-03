import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useSession } from '../../app/auth.tsx'
import { useStored } from '../../app/hooks.ts'
import { t } from '../../i18n/index.ts'

export type Audience = 'player' | 'organizer'

const KEY = 'nomad.audience'
const CLUB_FORM = '/clubs/new'

const asAudience = (value: string | null): Audience | null => (value === 'player' || value === 'organizer' ? value : null)

export function useAudience() {
  const [params, setParams] = useSearchParams()
  const [stored, setStored] = useStored(KEY, '')
  const fromQuery = asAudience(params.get('as'))

  useEffect(() => {
    if (!fromQuery) return
    setStored(fromQuery)
    setParams(
      (prev) => {
        if (!prev.get('as')) return prev
        const next = new URLSearchParams(prev)
        next.delete('as')
        return next
      },
      { replace: true },
    )
  }, [fromQuery, setParams, setStored])

  return { audience: fromQuery ?? asAudience(stored), choose: (next: Audience) => setStored(next) }
}

function OrganizerAction() {
  const { me } = useSession()
  if (me.clubs.length > 0) {
    return (
      <Link className="btn btn--primary" to="/manage">
        {t.landing.orgOpen}
      </Link>
    )
  }
  if (me.user) {
    return (
      <Link className="btn btn--primary" to={CLUB_FORM}>
        {t.landing.orgRegister}
      </Link>
    )
  }
  return (
    <Link className="btn btn--primary" to={`/register?returnTo=${encodeURIComponent(CLUB_FORM)}`}>
      {t.landing.orgCreate}
    </Link>
  )
}

const TABLES = [
  ['1', ''],
  ['2', 'is-busy'],
  ['3', ''],
  ['4', 'is-busy'],
  ['5', 'is-live'],
  ['6', ''],
] as const

const SLOTS = [
  ['18:00', 'busy'],
  ['19:00', 'free'],
  ['20:00', 'picked'],
  ['21:00', 'free'],
  ['22:00', 'busy'],
] as const

export function AudienceScreen({ audience, onChoose }: { audience: Audience | null; onChoose: (next: Audience) => void }) {
  if (audience === 'player') return null
  if (audience === 'organizer') {
    return (
      <section className="gate gate--desk">
        <div className="gate__copy">
          <p className="eyebrow">{t.landing.orgKicker}</p>
          <h1>{t.landing.orgTitle}</h1>
          <p className="gate__lead">{t.landing.orgLead}</p>
          <div className="hero__actions">
            <OrganizerAction />
          </div>
          <figure className="still">
            <img src="/hall-chairs.jpg" alt={t.landing.stillHallAlt} width={1200} height={900} />
          </figure>
        </div>
        <aside className="desk" aria-label={t.landing.s5Aria}>
          <p className="desk__label">
            <span className="dot" />
            {t.landing.s4Head}
          </p>
          <p className="desk__table">
            <b>5</b>
            <span>{t.landing.s4Table}</span>
          </p>
          <p className="desk__who">{t.landing.s4OpponentValue}</p>
          <p className="desk__stage">{t.landing.s4StageValue}</p>
          <div className="slots" aria-hidden="true">
            {SLOTS.map(([time, kind]) => (
              <span key={time} className={`slot slot--${kind}`}>
                {time}
              </span>
            ))}
          </div>
        </aside>
      </section>
    )
  }
  return (
    <section className="gate" aria-labelledby="audience-title">
      <div className="gate__copy">
        <p className="eyebrow">{t.landing.gateKicker}</p>
        <h1 id="audience-title">{t.landing.gateTitle}</h1>
      </div>
      <div className="gate__doors">
        <button type="button" className="gate__door gate__door--play" onClick={() => onChoose('player')}>
          <span className="gate__photo" aria-hidden="true">
            <img src="/hall.webp" alt="" width={1280} height={720} />
            <span className="gate__score">
              <b>+18</b>
              <span>{t.landing.s3Stronger}</span>
            </span>
          </span>
          <span className="gate__door-body">
            <b>{t.landing.playerDoor}</b>
            <span>{t.landing.playerDoorText}</span>
          </span>
        </button>
        <button type="button" className="gate__door gate__door--club" onClick={() => onChoose('organizer')}>
          <span className="gate__tables" aria-hidden="true">
            {TABLES.map(([n, kind]) => (
              <i key={n} className={kind}>
                {n}
              </i>
            ))}
          </span>
          <span className="gate__door-body">
            <b>{t.landing.organizerDoor}</b>
            <span>{t.landing.organizerDoorText}</span>
          </span>
        </button>
      </div>
    </section>
  )
}

export function loginPath(audience: Audience | null, hasClub: boolean) {
  if (audience === 'organizer' && !hasClub) return `/login?returnTo=${encodeURIComponent(CLUB_FORM)}`
  return '/login'
}
