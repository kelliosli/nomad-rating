import { useEffect, useState } from 'react'
import { Navigate } from 'react-router'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { t } from '../i18n/index.ts'
import { LangLinks, LangSelect } from '../ui/Lang.tsx'
import { ThemeToggle } from '../ui/ThemeToggle.tsx'
import { applyTheme, readTheme } from '../ui/theme.ts'
import type { Theme } from '../ui/theme.ts'
import { useSession } from './auth.tsx'
import { UserMenu } from './UserMenu.tsx'
import { NotificationBell } from '../features/notifications/Bell.tsx'
import { CallPopup } from '../features/conduct/CallPopup.tsx'
import { DialogHost } from '../ui/dialogs.tsx'
import { useFullscreenLayout } from './layout.ts'
import '../styles/app.css'

export function AppShell() {
  const { me } = useSession()
  const { pathname } = useLocation()
  const fullscreen = useFullscreenLayout()
  const [menu, setMenu] = useState(false)
  const [theme, setTheme] = useState(readTheme)

  function changeTheme(next: Theme) {
    applyTheme(next)
    setTheme(next)
  }

  useEffect(() => {
    window.scrollTo(0, 0)
    setMenu(false)
  }, [pathname])

  const gate = me.user?.mfaRequired ? '/mfa' : me.user?.needsWelcome ? '/welcome' : null
  if (gate && !['/mfa', '/welcome', '/logout'].includes(pathname))
    return <Navigate to={`${gate}?returnTo=${encodeURIComponent(pathname)}`} replace />

  const links = (
    <>
      <NavLink to="/tournaments">{t.nav.tournaments}</NavLink>
      <NavLink to="/rating">{t.nav.rating}</NavLink>
      <NavLink to="/clubs">{t.nav.clubs}</NavLink>
    </>
  )

  return (
    <div className={fullscreen ? 'app app--fullscreen' : 'app'}>
      <CallPopup />
      {!fullscreen && <DialogHost />}
      {!fullscreen && (
        <header className="topbar">
          <div className="topbar__in">
            <Link className="logo" to="/" aria-label="Nomad">
              <img src="/logo-horizontal.webp" alt="" width="190" height="38" />
            </Link>
            <nav className="mainnav" aria-label={t.common.sections}>
              {links}
            </nav>
            <div className="topbar__right">
              <button
                type="button"
                className="iconbtn topbar__burger"
                aria-expanded={menu}
                aria-label={menu ? t.common.close : t.menu.menu}
                onClick={() => setMenu((v) => !v)}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d={menu ? 'M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5' : 'M2.5 4.5h11M2.5 8h11M2.5 11.5h11'}
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
              <NotificationBell />
              <LangSelect />
              {me.user ? (
                <UserMenu theme={theme} onThemeChange={changeTheme} />
              ) : (
                <Link className="button button--sm button--primary" to="/login">
                  {t.nav.login}
                </Link>
              )}
            </div>
          </div>
          {menu && (
            <nav className="topbar__drawer" aria-label={t.common.sections}>
              {links}
            </nav>
          )}
        </header>
      )}
      <Outlet key={me.user?.id ?? 0} />
      {fullscreen && <DialogHost />}
      {!fullscreen && (
        <footer className="foot">
          <span>© 2026 Nomad</span>
          <div className="foot__controls">
            <ThemeToggle theme={theme} onChange={changeTheme} />
            <LangLinks />
          </div>
        </footer>
      )}
    </div>
  )
}
