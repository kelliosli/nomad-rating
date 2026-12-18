import { useMatches } from 'react-router'

export function useFullscreenLayout() {
  return useMatches().some((match) => match.handle === 'fullscreen')
}

export function useClubWorkspaceLayout() {
  return useMatches().some((match) => match.handle === 'club-workspace')
}
