// router.ts — ~20-line hash router (DESIGN.md §11): #/chargen, #/camp,
// #/fight, #/card, #/lab. No react-router.

import { useEffect, useState } from 'preact/hooks';

export function currentRoute(): string {
  return window.location.hash.replace(/^#/, '') || '/';
}

export function useHashRoute(): string {
  const [route, setRoute] = useState(currentRoute());

  useEffect(() => {
    const onHashChange = () => setRoute(currentRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return route;
}

/**
 * Move to a route from code (Loop 7.16).
 *
 * The career flow — accept an offer, watch the bout, read the aftermath — is
 * driven by state changes rather than by the player clicking a link, so it
 * needs a way to say where the app goes next. Setting `location.hash` fires
 * `hashchange`, which `useHashRoute` is already listening for, so this needs no
 * new machinery and the back button keeps working.
 *
 * `replace` swaps the current entry instead of pushing one, for a redirect the
 * player should not be able to go "back" into — landing on `#/fight` with no
 * active bout is a state, not a place they visited.
 */
export function navigate(route: string, options?: { replace?: boolean }): void {
  const hash = `#${route}`;
  if (window.location.hash === hash) return;
  if (options?.replace) window.location.replace(`${window.location.pathname}${window.location.search}${hash}`);
  else window.location.hash = hash;
}
