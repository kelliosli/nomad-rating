import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useSession } from '../app/auth.tsx'
import { t } from '../i18n/index.ts'

/** Name opens the account menu; a guest gets the sign-in link instead. */
export function UserMenu({ loginClassName = 'button button--sm button--primary' }: { loginClassName?: string }) {
  const { me, logout, setActiveClub } = useSession()
  const navigate = useNavigate()
  const { pathname, hash } = useLocation()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setOpen(false)
  }, [pathname, hash])

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!me.user) {
    return (
      <Link className={loginClassName} to="/login">
        {t.a.login}
      </Link>
    )
  }

  const name = me.player ? `${me.player.first_name} ${me.player.last_name}` : me.user.email
  const profileTo = me.player ? `/players/${me.player.id}` : '/me/profile'

  return (
    <div className="usermenu" ref={root}>
      <button type="button" className="usermenu__trigger" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)}>
        {name}
      </button>
      {open && (
        <div className="usermenu__panel" role="menu">
          <Link role="menuitem" to={profileTo} onClick={() => setOpen(false)}>
            {t.menu.profile}
          </Link>
          <Link role="menuitem" to="/me#bookings" onClick={() => setOpen(false)}>
            {t.menu.bookings}
          </Link>
          {me.clubs.map((c) => (
            <button
              key={c.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                void setActiveClub(c.id).then(() => navigate('/manage'))
              }}
            >
              {c.name}
            </button>
          ))}
          <Link role="menuitem" to="/me/security" onClick={() => setOpen(false)}>
            {t.menu.settings}
          </Link>
          <button
            type="button"
            role="menuitem"
            className="usermenu__out"
            onClick={() => {
              setOpen(false)
              // Leave guarded pages before the session drops, or they redirect to /login.
              navigate('/home')
              void logout()
            }}
          >
            {t.menu.logout}
          </button>
        </div>
      )}
    </div>
  )
}
