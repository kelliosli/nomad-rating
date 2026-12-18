import { useCallback, useEffect, useRef, useState } from 'react'
import { locale } from '../../i18n/locale.ts'
import { Link, useSearchParams } from 'react-router'
import { api } from '../../api/client.ts'
import type { RatingRow } from '../../api/types.ts'
import { useSession } from '../../app/auth.tsx'
import { t } from '../../i18n/index.ts'
import { Async, Delta, Seg } from '../../ui/kit.tsx'
import { RecalcBanner } from '../rating/widgets.tsx'

const PAGE_SIZE = 25

type RatingPage = { total: number; items: RatingRow[] }

const rowKey = (p: RatingRow) => (p.id == null ? `rttf-${p.rttf?.profileId}` : `player-${p.id}`)

export function RatingList() {
  const { me, cities } = useSession()
  const [params, setParams] = useSearchParams()
  const city = params.get('city') ?? ''
  const genderParam = params.get('gender')
  const gender = genderParam === 'm' || genderParam === 'f' ? genderParam : ''
  const kind = params.get('kind') === 'doubles' ? 'doubles' : 'singles'
  const ageMin = params.get('ageMin') ?? ''
  const ageMax = params.get('ageMax') ?? ''
  const inactive = params.get('inactive') === 'true'
  const term = params.get('q') ?? ''
  const [search, setSearch] = useState({ term, value: term })
  if (search.term !== term) {
    setSearch({ term, value: search.value.trim() === term ? search.value : term })
  }

  useEffect(() => {
    if (!params.has('page')) return
    const next = new URLSearchParams(params)
    next.delete('page')
    setParams(next, { replace: true })
  }, [params, setParams])

  useEffect(() => {
    const nextTerm = search.value.trim()
    if (nextTerm === term) return
    const id = setTimeout(() => {
      setParams((current) => {
        const next = new URLSearchParams(current)
        if (nextTerm) next.set('q', nextTerm)
        else next.delete('q')
        return next
      }, { replace: true })
    }, 300)
    return () => clearTimeout(id)
  }, [search.value, setParams, term])

  const query = new URLSearchParams()
  if (kind === 'doubles') query.set('kind', kind)
  if (city) query.set('city', city)
  if (gender) query.set('gender', gender)
  if (term) query.set('q', term)
  if (inactive) query.set('inactive', 'true')
  if (/^\d+$/.test(ageMin)) query.set('ageMin', ageMin)
  if (/^\d+$/.test(ageMax)) query.set('ageMax', ageMax)
  const filterQuery = query.toString()
  const setFilter = (name: string, value: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(name, value)
      else next.delete(name)
      return next
    })
  }

  return (
    <main className="page">
      <header className="pagehead">
        <h1>{t.r.title}</h1>
        <p>{t.r.lead}</p>
        <div className="filters">
          <select aria-label={t.common.city} value={city} onChange={(e) => setFilter('city', e.target.value)}>
            <option value="">{t.common.anyCity}</option>
            {cities.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name[locale]}
              </option>
            ))}
          </select>
          <Seg label={t.doubles.kind} value={kind} onChange={(value) => setFilter('kind', value === 'doubles' ? value : '')} options={[['singles', t.doubles.singles], ['doubles', t.doubles.doubles]]} />
          <Seg
            label={t.r.gender}
            value={gender}
            onChange={(value) => setFilter('gender', value)}
            options={[
              ['', t.common.all],
              ['m', t.r.men],
              ['f', t.r.women],
            ]}
          />
          <label className="check">
            {t.r.ageFrom}
            <input type="number" min={5} max={99} inputMode="numeric" style={{ width: 64 }} value={ageMin} onChange={(e) => setFilter('ageMin', e.target.value)} />
            {t.r.ageTo}
            <input type="number" min={5} max={99} inputMode="numeric" style={{ width: 64 }} value={ageMax} onChange={(e) => setFilter('ageMax', e.target.value)} />
          </label>
          <input type="search" maxLength={100} placeholder={t.r.searchName} aria-label={t.r.searchName} value={search.value} onChange={(e) => setSearch({ term, value: e.target.value })} />
          <label className="check">
            <input type="checkbox" checked={inactive} onChange={(e) => setFilter('inactive', e.target.checked ? 'true' : '')} />
            {t.r.showInactive}
          </label>
        </div>
      </header>
      <RecalcBanner />
      <RatingResults key={filterQuery} filterQuery={filterQuery} playerId={me.player?.id} />
    </main>
  )
}

function RatingResults({ filterQuery, playerId }: { filterQuery: string; playerId?: number }) {
  const sentinel = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ data: RatingPage | null; error: unknown; requestOffset: number | null; nextOffset: number | null }>({
    data: null,
    error: null,
    requestOffset: 0,
    nextOffset: 0,
  })
  const { data, error, requestOffset, nextOffset } = state
  const loading = requestOffset !== null
  const hasMore = nextOffset !== null

  const loadNext = useCallback(() => {
    setState((current) => {
      if (current.requestOffset !== null || current.nextOffset === null) return current
      return { ...current, error: null, requestOffset: current.nextOffset }
    })
  }, [])

  useEffect(() => {
    if (requestOffset === null) return
    const controller = new AbortController()
    const query = new URLSearchParams(filterQuery)
    query.set('limit', String(PAGE_SIZE))
    query.set('offset', String(requestOffset))

    api<RatingPage>(`/players?${query}`, { signal: controller.signal })
      .then(({ total, items }) => {
        if (controller.signal.aborted) return
        const offset = requestOffset + items.length
        setState((current) => {
          const existing = current.data?.items ?? []
          const seen = new Set(existing.map(rowKey))
          return {
            data: { total, items: [...existing, ...items.filter((player) => !seen.has(rowKey(player)))] },
            error: null,
            requestOffset: null,
            nextOffset: items.length > 0 && offset < total ? offset : null,
          }
        })
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState((current) => ({ ...current, error, requestOffset: null }))
      })

    return () => controller.abort()
  }, [filterQuery, requestOffset])

  useEffect(() => {
    const target = sentinel.current
    if (!target || loading || error || !hasMore) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadNext()
    }, { rootMargin: '0px 0px 160px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [error, hasMore, loadNext, loading])

  return (
    <section className="panel">
      <Async state={{ data, error, loading, reload: loadNext }} skeleton={3}>
        {(data) => (
          <>
            <p role="status" className="small muted">
              {data.items.length < data.total ? t.r.loaded(data.items.length, data.total) : t.r.total(data.total)}
            </p>
            <div className="tablewrap" aria-busy={loading}>
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{t.t.player}</th>
                    <th>{t.common.city}</th>
                    <th className="num">{t.t.rating}</th>
                    <th className="num">{t.r.d30}</th>
                    <th className="num">{t.r.matches}</th>
                    <th className="num">{t.r.wins}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((p) => (
                    <tr key={rowKey(p)} className={p.id != null && p.id === playerId ? 'is-me' : ''}>
                      <td className="rank">{p.rank}</td>
                      <td>
                        <span className="withava">
                          <span>
                            {p.id == null ? p.name : <Link to={`/players/${p.id}`}>{p.name}</Link>} <span className="muted small">{p.birthYear}</span>
                            {p.rttf && (
                              <>
                                {' '}
                                {p.rttf.url ? (
                                  <a className="chip" href={p.rttf.url} target="_blank" rel="noreferrer" title={t.r.rttfHint}>RTTF</a>
                                ) : (
                                  <span className="chip" title={t.r.rttfHint}>RTTF</span>
                                )}
                              </>
                            )}
                          </span>
                        </span>
                      </td>
                      <td className="muted">{p.city}</td>
                      <td className="num">
                        <b>{p.rating}</b>
                      </td>
                      <td className="num">
                        <Delta value={p.change30d} />
                      </td>
                      <td className="num">{p.matches ?? '—'}</td>
                      <td className="num">{p.winRate == null ? '—' : `${p.winRate}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.items.length === 0 && <p className="empty">{t.r.empty}</p>}
            {error ? (
              <div className="note note--error row row--between">
                <span role="status">{t.common.loadError}</span>
                <button type="button" className="button button--sm" onClick={loadNext}>{t.common.retry}</button>
              </div>
            ) : hasMore ? (
              <div ref={sentinel} className="rating-load-more small muted" role="status">
                {loading ? t.common.loading : null}
              </div>
            ) : null}
          </>
        )}
      </Async>
    </section>
  )
}
