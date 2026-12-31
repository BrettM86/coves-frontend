import { browser } from '$app/environment'
import { page } from '$app/state'
import { profile, type ServerSession } from '$lib/app/state/auth.svelte'
import { DEFAULT_INSTANCE_URL } from '$lib/app/state/instance.svelte'
import { instanceToURL } from '$lib/app/util/url'
import { currentRequestEvent } from '$lib/app/util/request-event'
import { renderingServerMarkup } from '$lib/app/util/ssr'
import { CovesClient } from './coves'
import { isBookmarkPath, isContentPath } from './coves/client'
import { saveSessionKey } from './coves/save-read'
import { proxyPath, requestToken, toProxyUrl } from './transport'

// Universal loads run before Kit publishes page.data. Only use their parent
// session during hydration: a cached feed can reuse its client after logout.
function contentSession(initialSession?: ServerSession | null) {
  if (!browser) return
  if (initialSession !== undefined && renderingServerMarkup())
    return initialSession?.authenticated ? initialSession : undefined
  if (profile.sessionGeneration && profile.isAuthenticated)
    return {
      account: profile.current,
      sessionGeneration: profile.sessionGeneration,
    }
  const session =
    typeof window !== 'undefined' ? page?.data?.session : undefined
  if (session?.authenticated && session.sessionGeneration) return session
}

/**
 * Custom fetch for the Coves XRPC client.
 *
 * Unlike the legacy `customFetch`, this does NOT throw on non-ok responses. Instead it
 * returns the raw Response so that XrpcClient can parse structured XRPC error
 * bodies and throw typed `XrpcError` instances.
 */
async function covesCustomFetch(
  func:
    | ((
        input: RequestInfo | URL,
        init?: RequestInit | undefined,
      ) => Promise<Response>)
    | undefined,
  input: RequestInfo | URL,
  init?: RequestInit | undefined,
  auth?: string,
  initialSession?: ServerSession | null,
): Promise<Response> {
  const f = func ?? fetch

  const headers = new Headers(init?.headers)
  headers.set('User-Agent', `Coves/${__VERSION__}`)

  const path = typeof input === 'string' ? new URL(input).pathname.slice(1) : ''
  if (isBookmarkPath(path)) {
    init = { ...init, signal: AbortSignal.timeout(30_000), redirect: 'error' }
    // Only the same-origin proxy consumes this marker, never the AppView.
    const generation = browser
      ? profile.sessionGeneration
      : func && auth === undefined
        ? currentRequestEvent()?.locals.sessionGeneration
        : undefined
    if (generation) headers.set('X-Coves-Session-Generation', generation)
  } else if (isContentPath(path)) {
    // Kit includes headers in its replay key. Match the browser's validated
    // generation on SSR proxy fetches without sending it upstream.
    const locals =
      !browser && func && auth === undefined
        ? currentRequestEvent()?.locals
        : undefined
    const generation = locals?.auth?.authenticated
      ? locals.sessionGeneration
      : contentSession(initialSession)?.sessionGeneration
    if (generation) headers.set('X-Coves-Session-Generation', generation)
  }

  if (browser) {
    const proxyInput = toProxyUrl(input)
    const proxyInit: RequestInit = {
      ...init,
      headers,
      credentials: 'include',
    }

    if (profile.isAuthenticated) {
      proxyInit.cache = 'no-store'
    }

    const generation = profile.sessionGeneration
    const authenticated = profile.isAuthenticated
    const response = await f(proxyInput, proxyInit)
    if (authenticated && response.status === 401)
      profile.expireSession(generation)
    return response
  } else {
    // A load's `fetch` (Kit's `event.fetch`) goes to the proxy too, which Kit
    // dispatches in-process with the visitor's cookie; the proxy injects the
    // credential and stamps the client address exactly as it does for the
    // browser. The point is the key Kit serializes the response under: it is
    // the proxy path the browser will ask for while hydrating, so hydration is
    // served from the page instead of fetching every SSR response a second
    // time. A direct upstream URL can never match, and the browser used to
    // repeat all of them.
    if (func && auth === undefined && !(input instanceof Request)) {
      return f(proxyPath(input.toString()), { ...init, headers })
    }

    const token = auth ?? requestToken(input)
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }

    const serverInit: RequestInit = {
      ...init,
      headers,
    }

    // An authenticated response is per-user and must never be cached.
    if (token) {
      serverInit.cache = 'no-store'
    }

    return f(input, serverInit)
  }
}

export function coves({
  instanceURL,
  func,
  auth,
  initialSession,
}: {
  instanceURL?: string
  func?: typeof fetch
  auth?: string
  initialSession?: ServerSession | null
} = {}): CovesClient {
  if (!instanceURL)
    instanceURL = profile.current.instance || DEFAULT_INSTANCE_URL

  const baseUrl = instanceToURL(instanceURL)

  return new CovesClient({
    baseUrl,
    saveSession: () => {
      const session = contentSession(initialSession)
      return (
        session && saveSessionKey(session.account, session.sessionGeneration)
      )
    },
    fetchFn: (input, init) =>
      covesCustomFetch(func, input, init, auth, initialSession),
  })
}
