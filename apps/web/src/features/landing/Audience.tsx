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

export function AudienceScreen({ audience, onChoose }: { audience: Audience | null; onChoose: (next: Audience) => void }) {
  if (audience === 'player') return null
  if (audience === 'organizer') {
    return (
      <section className="gate">
        <div className="gate__copy">
          <p className="eyebrow">{t.landing.orgKicker}</p>
          <h1>{t.landing.orgTitle}</h1>
          <p className="gate__lead">{t.landing.orgLead}</p>
          <ul className="gate__points">
            {t.landing.orgPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <div className="hero__actions">
            <OrganizerAction />
          </div>
        </div>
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
        <button type="button" className="gate__door" onClick={() => onChoose('player')}>
          <b>{t.landing.playerDoor}</b>
          <span>{t.landing.playerDoorText}</span>
        </button>
        <button type="button" className="gate__door" onClick={() => onChoose('organizer')}>
          <b>{t.landing.organizerDoor}</b>
          <span>{t.landing.organizerDoorText}</span>
        </button>
      </div>
    </section>
  )
}

export function loginPath(audience: Audience | null, hasClub: boolean) {
  if (audience === 'organizer' && !hasClub) return `/login?returnTo=${encodeURIComponent(CLUB_FORM)}`
  return '/login'
}
