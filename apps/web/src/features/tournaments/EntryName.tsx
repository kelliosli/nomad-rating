import { Fragment } from 'react'
import { Link } from 'react-router'
import type { PairMember } from '../../api/types.ts'

export function EntryName({ entry, linkPlayer = false }: {
  entry: { name: string; playerId: number; pairMembers?: PairMember[] | null }
  linkPlayer?: boolean
}) {
  if (entry.pairMembers?.length) return (
    <>
      {entry.pairMembers.map((member, index) => (
        <Fragment key={member.id}>
          {index > 0 && '/ '}
          <Link to={`/players/${member.id}`} title={member.name}>{member.label}</Link>
        </Fragment>
      ))}
    </>
  )
  return linkPlayer ? <Link to={`/players/${entry.playerId}`}>{entry.name}</Link> : entry.name
}
