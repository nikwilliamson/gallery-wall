import { useSyncExternalStore } from 'react';

/**
 * Hash routing, so the app works from any static path with no server rewrites.
 * Route grammar: `#/` planner, `#/debug` engine debug UI, `#/frames` retailer frame list QA, `#/objects` object list QA, `#/s/<payload>` reserved for share links.
 * Anything else is the planner.
 */
export type Route = { name: 'home' } | { name: 'debug' } | { name: 'frames' } | { name: 'objects' } | { name: 'share'; payload: string };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  if (path === 'debug') return { name: 'debug' };
  if (path === 'frames') return { name: 'frames' };
  if (path === 'objects') return { name: 'objects' };
  if (path.startsWith('s/')) return { name: 'share', payload: path.slice(2) };
  return { name: 'home' };
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
