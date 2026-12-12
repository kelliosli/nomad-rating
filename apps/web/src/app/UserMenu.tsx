import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { t } from '../i18n/index.ts'
import { locale } from '../i18n/locale.ts'
import { ThemeToggle } from '../ui/ThemeToggle.tsx'
import type { Theme } from '../ui/theme.ts'
import { useSession } from './auth.tsx'

const icon = (d: ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
)
const ICONS = {
  profile: icon(
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>,
  ),
  bookings: icon(
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>,
  ),
  settings: icon(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </>,
  ),
  club: icon(
    <>
      <path d="M4 21V8l8-5 8 5v13" />
      <path d="M9 21v-6h6v6" />
    </>,
  ),
  admin: icon(<path d="M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6l-8-3Z" />),
  logout: icon(<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" />),
}

/** The signed-in user's name in the header; opens profile, bookings, settings, clubs, theme and logout. */
export function UserMenu({ theme, onThemeChange }: { theme: Theme; onThemeChange: (theme: Theme) => void }) {
  const { me, cities, city, setCity, logout, setActiveClub } = useSession()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const { pathname } = useLocation()

  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  if (!me.user) return null
  const name = me.player ? `${me.player.first_name} ${me.player.last_name}` : me.user.email
  const activeClub = me.activeClubId ?? me.clubs[0]?.id
  const go = (to: string) => {
    setOpen(false)
    void navigate(to)
  }

  return (
    <div className="usermenu" ref={box}>
      <button type="button" className="usermenu__btn" aria-label={name} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="usermenu__icon" aria-hidden="true">
          {ICONS.profile}
        </span>
        <span className="usermenu__name">{name}</span>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="usermenu__pop" role="menu">
          <p className="usermenu__who">{t.menu.signedInAs(me.user.email)}</p>
          {me.player && (
            <>
              <button type="button" role="menuitem" className="usermenu__item" onClick={() => go('/me')}>
                {ICONS.profile}
                {t.menu.profile}
              </button>
              <button type="button" role="menuitem" className="usermenu__item" onClick={() => go('/me/bookings')}>
                {ICONS.bookings}
                {t.menu.bookings}
              </button>
            </>
          )}
          <button type="button" role="menuitem" className="usermenu__item" onClick={() => go(me.player ? '/me/profile' : '/me/security')}>
            {ICONS.settings}
            {t.menu.settings}
          </button>
          {me.clubs.length > 0 && (
            <>
              <p className="usermenu__label">{t.menu.clubs}</p>
              {me.clubs.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitem"
                  className={`usermenu__item${c.id === activeClub && pathname.startsWith('/manage') ? ' is-on' : ''}`}
                  onClick={() => {
                    setOpen(false)
                    void setActiveClub(c.id).then(() => navigate('/manage'))
                  }}
                >
                  {ICONS.club}
                  <span>
                    {c.name}
                    <small>{c.role === 'organizer' ? t.menu.organizer : t.menu.helper}</small>
                  </span>
                </button>
              ))}
            </>
          )}
          {me.user.role === 'admin' && (
            <button type="button" role="menuitem" className="usermenu__item" onClick={() => go('/admin')}>
              {ICONS.admin}
              {t.admin.title}
            </button>
          )}
          <div className="usermenu__sep" />
          <div className="usermenu__row">
            {t.common.city}
            <select aria-label={t.common.city} value={city} onChange={(e) => setCity(e.target.value)}>
              {cities.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name[locale]}
                </option>
              ))}
            </select>
          </div>
          <div className="usermenu__row">
            {t.menu.theme}
            <ThemeToggle theme={theme} onChange={onThemeChange} />
          </div>
          <div className="usermenu__sep" />
          <button
            type="button"
            role="menuitem"
            className="usermenu__item"
            onClick={() => {
              setOpen(false)
              void logout().then(() => navigate('/'))
            }}
          >
            {ICONS.logout}
            {t.nav.logout}
          </button>
        </div>
      )}
    </div>
  )
}
