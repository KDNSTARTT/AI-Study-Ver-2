// Shared sidebar nav helpers — pure logic so the active-state rule is testable.

/** A nav item is a candidate when the pathname equals it or lives under it. */
export function navHrefMatches(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The nav item the sidebar should highlight for this pathname: the longest matching href wins, so "/review/flashcards" never also lights up "/review". */
export function activeNavHref(pathname: string, hrefs: string[]): string | null {
  let best: string | null = null;
  for (const href of hrefs) {
    if (!navHrefMatches(pathname, href)) continue;
    if (best === null || href.length > best.length) best = href;
  }
  return best;
}
