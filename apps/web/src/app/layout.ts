import { useMatches } from 'react-router'

export function useFullscreenLayout() {
  return useMatches().some((match) => match.handle === 'fullscreen')
}
