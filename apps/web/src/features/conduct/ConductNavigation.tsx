import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { StageView } from '../../api/types.ts'
import { t } from '../../i18n/index.ts'
import type { ConductState, HallState } from './types.ts'

export function ConductHeader({
  id,
  backTo,
  title,
  categories = [],
  children,
  actions,
}: {
  id: string
  backTo: string
  title?: string
  categories?: HallState['categories']
  children?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="conduct-header">
      <Link
        className="conduct-control conduct-header__back"
        to={backTo}
        aria-label={t.common.back}
        title={t.common.back}
      >
        ←
      </Link>
      {children}
      <div className="conduct-header__event">
        {title && (
          <span className="conduct-header__title" title={title}>
            {title}
          </span>
        )}
        {categories.length > 1 && (
          <nav className="conduct-categories" aria-label={t.cat.title}>
            {categories.map((category) => (
              <Link
                key={category.id}
                className="conduct-control"
                to={`/manage/tournaments/${category.id}/conduct`}
                aria-current={String(category.id) === id ? 'page' : undefined}
                title={t.t.status[category.status] ?? category.status}
              >
                <span className="conduct-category-dot" data-status={category.status} aria-hidden="true" />
                {category.name ?? t.cat.main}
              </Link>
            ))}
          </nav>
        )}
      </div>
      {actions && <div className="conduct-header__actions">{actions}</div>}
    </header>
  )
}

export function StageProgress({
  stages,
  selected,
  onStage,
  tables,
}: {
  stages: StageView[]
  selected?: string
  onStage: (key: string) => void
  tables: ConductState['tables']
}) {
  const remaining = stages.reduce(
    (count, stage) => {
      const group = 'groups' in stage
      const matches = group ? stage.groups.flatMap((entry) => entry.matches) : stage.matches
      count[group ? 'groups' : 'bracket'] += matches.filter(
        (match) => match.winnerEntryId == null && match.status !== 'annulled' && match.resultType !== 'bye',
      ).length
      return count
    },
    { groups: 0, bracket: 0 },
  )
  const occupied = tables.filter(({ match }) => match).length
  return (
    <section className="conduct-progress" aria-label={t.conduct.progress}>
      <nav className="conduct-progress__stages" aria-label={t.conduct.allStages}>
        {stages.map((stage) => (
          <button
            key={stage.key}
            type="button"
            aria-pressed={selected === stage.key}
            data-status={stage.status}
            onClick={() => onStage(stage.key)}
          >
            <span aria-hidden="true" />
            {stage.name}
          </button>
        ))}
      </nav>
      <div className="conduct-progress__stats">
        {(remaining.groups > 0 || remaining.bracket > 0) && <span>{t.conduct.remainingMatches}</span>}
        {remaining.groups > 0 && (
          <span>
            {t.t.groups} <b>{remaining.groups}</b>
          </span>
        )}
        {remaining.bracket > 0 && (
          <span>
            {t.t.bracket} <b>{remaining.bracket}</b>
          </span>
        )}
        {!!tables.length && (
          <span>
            {t.conduct.tablesOccupied}{' '}
            <b>
              {occupied} / {tables.length}
            </b>
          </span>
        )}
      </div>
    </section>
  )
}
