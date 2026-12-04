import { useEffect, useLayoutEffect, useRef } from 'react'
import { Navigate } from 'react-router'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { t } from '../i18n/index.ts'
import { LangLinks, LangSelect } from '../ui/Lang.tsx'
import { UserMenu } from '../ui/UserMenu.tsx'
import { useSession } from './auth.tsx'
import { NotificationBell } from '../features/notifications/Bell.tsx'
import { CallPopup } from '../features/conduct/CallPopup.tsx'
import { DialogHost } from '../ui/dialogs.tsx'
import '../styles/app.css'

export function AppShell() {
  const { me } = useSession()
  const { pathname, hash } = useLocation()

  useEffect(() => {
    // The router scrolls to the top after this effect, so a hash target is applied on the next frame.
    if (!hash) {
      window.scrollTo(0, 0)
      return
    }
    const id = hash.slice(1)
    const frame = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView())
    return () => cancelAnimationFrame(frame)
  }, [pathname, hash])

  // Nav moves to its own row whenever the single-row header would overflow.
  const barRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = barRef.current
    if (!el) return
    const fit = () => {
      el.classList.remove('is-stacked')
      const nav = el.querySelector('.mainnav')
      const right = el.querySelector('.topbar__right')
      const logo = el.querySelector('.logo')
      if (!nav || !right || !logo) return
      const gap = 12
      const navBox = nav.getBoundingClientRect()
      const logoBox = logo.getBoundingClientRect()
      const rightBox = right.getBoundingClientRect()
      el.classList.toggle('is-stacked', navBox.left < logoBox.right + gap || navBox.right > rightBox.left - gap)
    }
    fit()
    void document.fonts.ready.then(fit)
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  })

  const gate = me.user?.mfaRequired ? '/mfa' : me.user?.needsWelcome ? '/welcome' : null
  if (gate && !['/mfa', '/welcome', '/logout'].includes(pathname))
    return <Navigate to={`${gate}?returnTo=${encodeURIComponent(pathname)}`} replace />

  return (
    <div className="app">
      <CallPopup />
      <DialogHost />
      <header className="topbar">
        <div className="topbar__in" ref={barRef}>
          <Link className="logo" to="/" aria-label="Nomad">
            Nomad
          </Link>
          <nav className="mainnav" aria-label={t.common.sections}>
            <NavLink to="/tournaments">{t.nav.tournaments}</NavLink>
            <NavLink to="/rating">{t.nav.rating}</NavLink>
            <NavLink to="/clubs">{t.nav.club}</NavLink>
          </nav>
          <div className="topbar__right">
            <NotificationBell />
            {me.user ? (
              <>
                <LangSelect />
                <UserMenu />
              </>
            ) : (
              <>
                <UserMenu />
                <LangSelect />
              </>
            )}
          </div>
        </div>
      </header>
      <Outlet key={me.user?.id ?? 0} />
      <footer className="foot">
        <span>© 2026 Nomad</span>
        <LangLinks />
      </footer>
    </div>
  )
}
