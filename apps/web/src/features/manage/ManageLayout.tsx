import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  Coins,
  House,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Settings,
  Trophy,
  X,
} from 'lucide-react'
import { Link, NavLink, Navigate, Outlet, useOutletContext } from 'react-router'
import { api } from '../../api/client.ts'
import type { ClubRight, MyClub, PlayerSearchItem } from '../../api/types.ts'
import { useSession } from '../../app/auth.tsx'
import { useFullscreenLayout } from '../../app/layout.ts'
import { useApi, useStored } from '../../app/hooks.ts'
import { t } from '../../i18n/index.ts'
import { Async } from '../../ui/kit.tsx'
import { ThemeToggle, type ThemeControls } from '../../ui/ThemeToggle.tsx'
import { VIEW_AS_KEY } from '../admin/AdminTools.tsx'
import './workspace.css'

const viewAsId = () => {
  try {
    return sessionStorage.getItem(VIEW_AS_KEY)
  } catch {
    return null
  }
}

type Need = ClubRight | 'organizer' | 'any'
export type ClubCtx = { club: MyClub; can: (right: Need) => boolean }
export const useClub = () => useOutletContext<ClubCtx>()

const SECTIONS = [
  { to: 'today', right: 'any', label: t.workspace.home, Icon: House },
  { to: 'club', right: 'organizer', label: t.clubreg.clubSection, Icon: Building2 },
  { to: 'tournaments', right: 'tournaments', label: t.m.tournaments, Icon: Trophy },
  { to: 'bookings', right: 'bookings', label: t.m.desk, Icon: CalendarDays },
  { to: 'settings', right: 'club', label: t.workspace.settings, Icon: Settings },
  { to: 'finance', right: 'finance', label: t.finance.title, Icon: Coins },
  { to: 'appeals', right: 'organizer', label: t.workspace.appeals, Icon: MessageSquare },
] as const

function WorkspaceNavigation({
  club,
  clubs,
  can,
  selectClub,
  onNavigate,
  onExit,
  toggle,
}: {
  club: MyClub
  clubs: MyClub[]
  can: ClubCtx['can']
  selectClub: (id: number) => void
  onNavigate?: () => void
  onExit?: () => void
  toggle: ReactNode
}) {
  const themeControls = useOutletContext<ThemeControls>()
  return (
    <>
      <div className="club-workspace__controls">
        <Link className="club-workspace__link club-workspace__exit" to="/" title={t.workspace.exit} onClick={onExit}>
          <ArrowLeft aria-hidden="true" />
          <span className="club-workspace__label">{t.workspace.exit}</span>
        </Link>
        {toggle}
      </div>
      <div className="club-workspace__club">
        {clubs.length > 1 ? (
          <select
            aria-label={t.workspace.activeClub}
            value={club.id}
            onChange={(e) => {
              selectClub(Number(e.target.value))
              onNavigate?.()
            }}
          >
            {clubs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : (
          <strong title={club.name}>{club.name}</strong>
        )}
      </div>
      <nav className="club-workspace__nav" aria-label={t.m.title}>
        {SECTIONS.filter(({ right }) => can(right)).map(({ to, label, Icon }) => (
          <NavLink key={to} to={`/manage/${to}`} className="club-workspace__link" title={label} onClick={onNavigate}>
            <Icon aria-hidden="true" />
            <span className="club-workspace__label">{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="club-workspace__bottom">
        <div className="club-workspace__theme">
          <ThemeToggle {...themeControls} />
        </div>
        {can('organizer') && (
          <NavLink to="/manage/audit" className="club-workspace__link" title={t.helpers.audit} onClick={onNavigate}>
            <ScrollText aria-hidden="true" />
            <span className="club-workspace__label">{t.helpers.audit}</span>
          </NavLink>
        )}
      </div>
    </>
  )
}

function ClubWorkspace({
  club,
  clubs,
  can,
  selectClub,
  readOnly,
  onExit,
}: ClubCtx & { clubs: MyClub[]; selectClub: (id: number) => void; readOnly: ReactNode; onExit?: () => void }) {
  const [sidebar, setSidebar] = useStored('nomad.club-sidebar', 'expanded')
  const collapsed = sidebar === 'collapsed'
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 761px)')
    const closeOnDesktop = () => {
      if (desktop.matches) drawer.current?.close()
    }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  const closeDrawer = () => drawer.current?.close()
  const collapsedLabel = collapsed ? t.workspace.expand : t.workspace.collapse
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose
  const navigation = { club, clubs, can, selectClub, onExit }

  return (
    <div className={`club-workspace${collapsed ? ' club-workspace--collapsed' : ''}`}>
      <aside className="club-workspace__sidebar">
        <WorkspaceNavigation
          {...navigation}
          toggle={
            <button
              type="button"
              className="club-workspace__icon"
              aria-label={collapsedLabel}
              title={collapsedLabel}
              aria-expanded={!collapsed}
              onClick={() => setSidebar(collapsed ? 'expanded' : 'collapsed')}
            >
              <CollapseIcon aria-hidden="true" />
            </button>
          }
        />
      </aside>
      <div className="club-workspace__mobile">
        <button
          type="button"
          className="button button--sm"
          aria-haspopup="dialog"
          aria-expanded={drawerOpen}
          onClick={() => {
            drawer.current?.showModal()
            setDrawerOpen(true)
          }}
        >
          <Menu size={18} aria-hidden="true" />
          {t.menu.menu}
        </button>
        <strong className="club-workspace__mobile-club-name">{club.name}</strong>
      </div>
      <dialog
        className="club-workspace__drawer"
        ref={drawer}
        aria-label={t.m.title}
        onClose={() => setDrawerOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeDrawer()
        }}
      >
        <div className="club-workspace__drawer-body">
          <WorkspaceNavigation
            {...navigation}
            onNavigate={closeDrawer}
            toggle={
              <button
                type="button"
                className="club-workspace__icon"
                autoFocus
                aria-label={t.common.close}
                onClick={closeDrawer}
              >
                <X aria-hidden="true" />
              </button>
            }
          />
        </div>
      </dialog>
      <main className="club-workspace__main">
        {readOnly}
        <Outlet context={{ club, can } satisfies ClubCtx} />
      </main>
    </div>
  )
}

export function ManageLayout() {
  const { me, ready, setActiveClub } = useSession()
  const fullscreen = useFullscreenLayout()
  // «View as club» (4.8): an admin opens any club read-only; the server rejects every write.
  const [viewAs, setViewAs] = useState(viewAsId)
  const asAdmin = viewAs && me.user?.role === 'admin' ? viewAs : null
  const own = useApi<MyClub[]>(me.user && !asAdmin ? '/my/clubs' : null)
  const viewed = useApi<MyClub>(asAdmin ? `/admin/clubs/${asAdmin}/view` : null)
  const clubs = asAdmin ? { ...viewed, data: viewed.data ? [viewed.data] : null } : own
  const clubId = me.activeClubId ?? null
  if (ready && !me.user) return <Navigate to="/login" replace />
  const exitPreview = () => {
    try {
      sessionStorage.removeItem(VIEW_AS_KEY)
    } catch {
      /* storage blocked */
    }
    setViewAs(null)
  }
  const readOnly = asAdmin && (
    <p className="note row row--between">
      {t.admin2.readOnly}
      <button type="button" className="button button--sm" onClick={exitPreview}>
        {t.admin2.exit}
      </button>
    </p>
  )
  return (
    <Async state={clubs}>
      {(list) => {
        const club = list.find((c) => c.id === clubId) ?? list[0]
        if (!club)
          return (
            <main className="page">
              <p className="note">{t.m.noClub}</p>
              <Link to="/">{t.workspace.exit}</Link>
            </main>
          )
        const can = (right: Need) =>
          right === 'any' || club.role === 'organizer' || (right !== 'organizer' && club.rights.includes(right))
        return fullscreen ? (
          <main className="manage-fullscreen">
            {readOnly}
            <Outlet context={{ club, can } satisfies ClubCtx} />
          </main>
        ) : (
          <ClubWorkspace
            key={club.id}
            club={club}
            clubs={list}
            can={can}
            selectClub={(id) => void setActiveClub(id)}
            readOnly={readOnly}
            onExit={asAdmin ? exitPreview : undefined}
          />
        )
      }}
    </Async>
  )
}

export function ManageIndex() {
  return <Navigate to="today" replace />
}

export function ManageSectionTabs({ section }: { section: 'tournaments' | 'settings' }) {
  const { can } = useClub()
  return (
    <nav
      className="seg club-workspace__tabs"
      aria-label={section === 'tournaments' ? t.m.tournaments : t.workspace.settings}
    >
      {section === 'tournaments' ? (
        <>
          <NavLink to="/manage/tournaments" end>
            {t.m.tournaments}
          </NavLink>
          <NavLink to="/manage/tournaments/leagues">{t.leagues.title}</NavLink>
        </>
      ) : (
        <>
          <NavLink to="/manage/settings" end>
            {t.m.settings}
          </NavLink>
          {can('organizer') && <NavLink to="/manage/settings/helpers">{t.helpers.title}</NavLink>}
        </>
      )}
    </nav>
  )
}

export function Guard({ right, children }: { right: Need; children: React.ReactNode }) {
  const { can } = useClub()
  return can(right) ? <>{children}</> : <p className="note note--error">{t.m.noRight}</p>
}

export function PlayerSearch({ onPick, placeholder }: { onPick: (p: PlayerSearchItem) => void; placeholder?: string }) {
  const [q, setQ] = useState('')
  const [items, setItems] = useState<PlayerSearchItem[]>([])
  useEffect(() => {
    if (q.trim().length < 2) {
      setItems([])
      return
    }
    let alive = true
    const id = setTimeout(() => {
      api<PlayerSearchItem[]>(`/players/search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => alive && setItems(r))
        .catch(() => {})
    }, 250)
    return () => {
      alive = false
      clearTimeout(id)
    }
  }, [q])
  return (
    <div className="stack">
      <input
        type="search"
        value={q}
        placeholder={placeholder ?? t.r.searchName}
        aria-label={placeholder ?? t.r.searchName}
        onChange={(e) => setQ(e.target.value)}
      />
      {items.length > 0 && (
        <div className="suggest">
          {items.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onPick(p)
                setQ('')
              }}
            >
              {p.name}{' '}
              <span className="muted small">
                · {p.birthYear} · {p.city} · {p.rating ?? '—'}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
