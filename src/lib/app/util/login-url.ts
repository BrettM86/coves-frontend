const AUTH_PAGES = new Set(['/login', '/signup'])

/** A same-site path: starts with one `/` and is not protocol-relative. */
function isLocalPath(value: string): boolean {
  return (
    value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')
  )
}

/**
 * The page to return to after signing in or up. A destination that is itself
 * the log-in or sign-up page is unwrapped to that page's own `redirect`, so
 * hopping between the two never sends the user back to an auth page. Anything
 * that is not a local path, at any hop, returns home.
 */
export function authReturnTarget(destination: string | null): string {
  let target = destination ?? '/'
  for (let hop = 0; hop < 10; hop++) {
    if (!isLocalPath(target)) return '/'
    let url: URL
    try {
      url = new URL(target, 'http://local.invalid')
    } catch {
      return '/'
    }
    if (url.origin !== 'http://local.invalid') return '/'
    const pathname = url.pathname.replace(/\/+$/, '') || '/'
    if (!AUTH_PAGES.has(pathname)) return target
    target = url.searchParams.get('redirect') ?? '/'
  }
  return '/'
}

/** Builds a login link while keeping the current destination for the return trip. */
export function loginUrl(url: URL): string {
  return (
    '/login?' +
    new URLSearchParams({
      redirect: authReturnTarget(url.pathname + url.search + url.hash),
    })
  )
}

/**
 * Builds a sign-up link that returns to the current page afterwards. Links to
 * /signup must load a full document: that route adds Turnstile to the page's
 * Content-Security-Policy, which a client-side navigation would not pick up.
 */
export function signupUrl(url: URL): string {
  return (
    '/signup?' +
    new URLSearchParams({
      redirect: authReturnTarget(url.pathname + url.search + url.hash),
    })
  )
}
