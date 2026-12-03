import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '../../app/auth.tsx'
import { t } from '../../i18n/index.ts'
import { AudienceScreen, loginPath, useAudience } from './Audience.tsx'
import { LiveSection } from './LiveSection.tsx'
import { LangSelect } from '../../ui/Lang.tsx'
import './landing.css'

export function Landing() {
  const [menu, setMenu] = useState(false)
  const { audience, choose } = useAudience()
  const { me } = useSession()
  const close = () => setMenu(false)
  const mode = audience === 'player' ? 'is-player' : audience === 'organizer' ? 'is-organizer' : 'is-choosing'

  return (
    <div className={`landing ${mode}`}>
      <header className={`hud${menu ? ' is-open' : ''}`}>
        <a className="hud__logo" href="#top" aria-label={t.landing.toStart}>
          <span className="hud__mark" aria-hidden="true" />
          Nomad
        </a>
        <button
          type="button"
          className="hud__menu"
          aria-expanded={menu}
          aria-controls="landing-nav"
          onClick={() => setMenu((open) => !open)}
        >
          {t.landing.menu}
        </button>
        <nav id="landing-nav" className="hud__nav" aria-label={t.common.sections} onClick={close}>
          <Link to="/tournaments">{t.nav.tournaments}</Link>
          <Link to="/rating">{t.nav.rating}</Link>
          <Link to="/clubs">{t.nav.clubs}</Link>
        </nav>
        {audience && (
          <button type="button" className="hud__switch" onClick={() => choose(audience === 'player' ? 'organizer' : 'player')}>
            {audience === 'player' ? t.landing.switchToOrganizer : t.landing.switchToPlayer}
          </button>
        )}
        <Link className="hud__login" to={loginPath(audience, me.clubs.length > 0)} onClick={close}>
          {t.landing.login}
        </Link>
        <div className="hud__lang">
          <LangSelect />
        </div>
      </header>

      <main id="top">
        <AudienceScreen audience={audience} onChoose={choose} />
        <section className="hero">
          <div className="hero__scene">
            <img src="/hall.webp" alt={t.landing.sceneAlt} width={1280} height={720} fetchPriority="high" />
          </div>
          <div className="hero__copy">
            <p className="eyebrow">{t.landing.kicker}</p>
            <h1>{t.landing.headline}</h1>
            <p className="hero__lead">{t.landing.lead}</p>
            <div className="hero__actions">
              <Link className="btn btn--primary" to="/tournaments">
                {t.landing.findTournament}
              </Link>
            </div>
          </div>
          <article className="slip">
            <p className="slip__where">
              {t.landing.s1Chips[3]}
              <span aria-hidden="true">·</span>
              {t.landing.s1Chips[0]}
            </p>
            <p className="slip__player">{t.landing.s4OpponentValue}</p>
            <p className="slip__change">
              <b>+18</b>
              <span>{t.landing.s3Stronger}</span>
            </p>
            <p className="slip__meta">{t.landing.s1Chips[1]}</p>
          </article>
        </section>

        <div className="sheet">
          <section className="band band--split" id="serve">
            <div className="band__copy">
              <p className="eyebrow">{t.landing.s1Eyebrow}</p>
              <h2>
                {t.landing.s1TitleA}
                {t.landing.s1TitleB}
              </h2>
              <p>{t.landing.s1Text}</p>
              <ul className="chips">
                {t.landing.s1Chips.map((chip) => (
                  <li key={chip}>{chip}</li>
                ))}
              </ul>
            </div>
            <figure className="still">
              <img src="/hall-chairs.jpg" alt={t.landing.stillHallAlt} width={1200} height={900} />
            </figure>
          </section>

          <section className="band band--split" id="signup">
            <div className="band__copy">
              <p className="eyebrow">{t.landing.s2Eyebrow}</p>
              <h2>
                {t.landing.s2TitleA}
                {t.landing.s2TitleB}
              </h2>
              <ol className="steps">
                {t.landing.s2Steps.map(([title, detail]) => (
                  <li key={title}>
                    <b>{title}</b>
                    <span>{detail}</span>
                  </li>
                ))}
              </ol>
            </div>
            <article className="card">
              <div className="card__date">
                <b>{t.landing.s1Chips[3]}</b>
                <span>18:00</span>
              </div>
              <h3>{t.landing.s1Eyebrow}</h3>
              <p className="card__club">{t.landing.s1Chips[0]}</p>
              <div className="card__meta">
                <span className="badge">{t.landing.s1Chips[1]}</span>
                <span className="badge badge--ghost">{t.landing.s1Chips[2]}</span>
              </div>
              <div className="meter" aria-hidden="true">
                <div style={{ width: '62%' }} />
              </div>
            </article>
          </section>

          <section className="band band--split" id="rating">
            <figure className="still">
              <img src="/table-close.jpg" alt={t.landing.stillTableAlt} width={1200} height={900} />
            </figure>
            <div className="band__copy">
              <p className="eyebrow">{t.landing.s3Eyebrow}</p>
              <h2>
                {t.landing.s3TitleA}
                {t.landing.s3TitleB}
                {t.landing.s3TitleC}
              </h2>
              <p className="formula">
                E<sub>A</sub> = 1 / (1 + 10
                <sup>
                  (R<sub>B</sub> − R<sub>A</sub>) / 400
                </sup>
                )
              </p>
              <div className="deltas">
                <div>
                  <b>+6</b>
                  <span>{t.landing.s3Weaker}</span>
                </div>
                <div>
                  <b className="is-key">+18</b>
                  <span>{t.landing.s3Stronger}</span>
                </div>
                <div>
                  <b>3</b>
                  <span>{t.landing.s3Calibration}</span>
                </div>
              </div>
            </div>
          </section>

          <section className="band band--split" id="call">
            <div className="band__copy">
              <p className="eyebrow">{t.landing.s4Eyebrow}</p>
              <h2>
                {t.landing.s4TitleA}
                {t.landing.s4TitleB}
                {t.landing.s4TitleC}
              </h2>
              <p>{t.landing.s4Text}</p>
            </div>
            <article className="notice" role="img" aria-label={t.landing.s4Aria}>
              <div className="notice__head">
                <span className="dot" />
                {t.landing.s4Head}
              </div>
              <p className="notice__label">{t.landing.s4Table}</p>
              <p className="notice__num">5</p>
              <dl>
                <dt>{t.landing.s4Opponent}</dt>
                <dd>{t.landing.s4OpponentValue}</dd>
                <dt>{t.landing.s4Stage}</dt>
                <dd>{t.landing.s4StageValue}</dd>
              </dl>
              <div className="notice__actions">
                <span className="btn btn--primary btn--sm">{t.landing.s4Coming}</span>
                <span className="btn btn--sm">{t.landing.s4Cant}</span>
              </div>
            </article>
          </section>

          <section className="band band--split" id="booking">
            <div className="band__copy">
              <p className="eyebrow">{t.landing.s5Eyebrow}</p>
              <h2>
                {t.landing.s5TitleA}
                {t.landing.s5TitleB}
              </h2>
              <p>{t.landing.s5Text}</p>
            </div>
            <div className="slots" aria-label={t.landing.s5Aria}>
              {(
                [
                  ['18:00', 'busy'],
                  ['19:00', 'free'],
                  ['20:00', 'picked'],
                  ['21:00', 'free'],
                  ['22:00', 'busy'],
                ] as const
              ).map(([time, kind]) => (
                <span key={time} className={`slot slot--${kind}`}>
                  {time}
                </span>
              ))}
            </div>
          </section>

          <section className="band band--close" id="final">
            <div className="band__copy">
              <p className="eyebrow">{t.landing.s6Eyebrow}</p>
              <h2>
                {t.landing.s6TitleA}
                {t.landing.s6TitleB}
              </h2>
              <div className="hero__actions">
                <Link className="btn btn--primary" to="/tournaments">
                  {t.landing.s6Tournaments}
                </Link>
              </div>
            </div>
          </section>
        </div>

        <LiveSection />
      </main>
    </div>
  )
}
