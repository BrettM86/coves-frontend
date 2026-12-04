/** Builds a login link while keeping the current destination for the return trip. */
export function loginUrl(url: URL): string {
  const destination =
    url.pathname === '/login'
      ? (url.searchParams.get('redirect') ?? '/')
      : url.pathname + url.search + url.hash
  return '/login?' + new URLSearchParams({ redirect: destination })
}

/**
 * Builds a sign-up link that returns to the current page afterwards. Links to
 * /signup must load a full document: that route adds Turnstile to the page's
 * Content-Security-Policy, which a client-side navigation would not pick up.
 */
export function signupUrl(url: URL): string {
  return (
    '/signup?' +
    new URLSearchParams({ redirect: url.pathname + url.search + url.hash })
  )
}
