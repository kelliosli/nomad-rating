import { Link } from 'react-router'
import { useSession } from '../../app/auth.tsx'
import { t } from '../../i18n/index.ts'

const ARROW = (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3 8h8.5M8.2 4.2 12.2 8l-4 3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

type CardProps = { n: string; title: string; text: string; to?: string; hero?: boolean; cta?: { to: string; label: string } }

/** Role card of the «Я хочу…» screen; without `to` it is a not-yet-available section. */
function RoleCard({ n, title, text, to, hero, cta }: CardProps) {
  const body = (
    <>
      <h2 className="gcard__title">{title}</h2>
      <p className="gcard__text">{text}</p>
    </>
  )
  return (
    <article className={`gcard${hero ? ' gcard--hero' : ''}${to && !cta ? ' gcard--cue' : ''}${to ? '' : ' gcard--soon'}`}>
      {to ? (
        <Link className="gcard__main" to={to}>
          {!cta && (
            <span className="gcard__cue" aria-hidden="true">
              {ARROW}
            </span>
          )}
          {body}
        </Link>
      ) : (
        <div className="gcard__main">
          {body}
          <span className="chip gcard__soon">{t.home.soon}</span>
        </div>
      )}
      {cta && (
        <Link className="button button--primary gcard__cta" to={cta.to}>
          {cta.label} {ARROW}
        </Link>
      )}
      <span className="gcard__num" aria-hidden="true">
        {n}
      </span>
    </article>
  )
}

/** Home: what Nomad is and the six «Я хочу…» entry points (UI prototypes, December 2026). */
export function Home() {
  const { me } = useSession()
  const club = me.clubs.find((c) => c.status !== 'blocked')
  const runsTournaments = me.clubs.some((c) => c.status !== 'blocked' && (c.role === 'organizer' || c.rights.includes('tournaments')))
  return (
    <main className="page home">
      <section className="home__intro" aria-labelledby="home-title">
        <h1 id="home-title">{t.home.introTitle}</h1>
        <p>{t.home.introText}</p>
      </section>

      <div className="home__choose">
        <h2>
          {t.home.titleLead} {t.home.titleAccent}
        </h2>
        <p>{t.home.subtitle}</p>
      </div>

      <p className="kicker">{t.home.forPlayers}</p>
      <div className="home__players">
        <RoleCard n="01" hero title={t.home.playTitle} text={t.home.playText} to="/tournaments" cta={{ to: '/tournaments', label: t.home.playCta }} />
        <RoleCard n="02" title={t.home.trainTitle} text={t.home.trainText} />
        <RoleCard n="03" title={t.home.bookTitle} text={t.home.bookText} to="/booking" />
      </div>

      <p className="kicker">{t.home.forPros}</p>
      <div className="home__pros">
        <RoleCard n="04" title={t.home.runTitle} text={t.home.runText} to={runsTournaments ? '/manage/tournaments' : '/clubs/new'} />
        <RoleCard n="05" title={t.home.coachTitle} text={t.home.coachText} />
        <RoleCard n="06" title={t.home.clubTitle} text={t.home.clubText} to={club ? '/manage' : '/clubs/new'} />
      </div>

      <Link className="home__rating" to="/rating">
        {t.home.ratingLink} {ARROW}
      </Link>
    </main>
  )
}
