/**
 * Event builders shared by the proxy route's tests, so every test drives the
 * real handlers with the same event shape and the one unavoidable cast lives
 * here.
 *
 * Test-only module: never import from production code.
 */
import type { Cookies } from '@sveltejs/kit'
import { vi } from 'vitest'
import type { InstanceURL, SealedToken } from '$lib/server/session'
import { createMockEvent } from '$lib/test-utils/request-event'
import type { GET } from './[...path]/+server'

export type ProxyEvent = Parameters<typeof GET>[0]

export type UpstreamFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>

export interface ProxyEventOptions {
  /** The proxied path, as the `[...path]` route param. */
  path: string
  /**
   * Installed as the global fetch, which carries the upstream hop. Defaults to
   * one that rejects, so a test that forgot to stub it never reaches the
   * network.
   */
  upstreamFetch?: UpstreamFetch
  /** Defaults to POST when `body` is set, GET otherwise (see createMockEvent). */
  method?: string
  headers?: Record<string, string>
  /** JSON-serialized into the request body (see createMockEvent). */
  body?: unknown
  /** Defaults to `https://coves.social/api/proxy/${path}`. */
  url?: string
  /** Defaults to no cookies. */
  cookies?: Cookies
  /** Defaults to unauthenticatedLocals(). */
  locals?: App.Locals
  /** Defaults to returning 127.0.0.1. */
  getClientAddress?: () => string
}

/**
 * Builds a proxy event whose upstream hop is a stubbed `globalThis.fetch`.
 *
 * The event's own `fetch` is present but throws. Kit's per-request fetch
 * re-attaches the inbound cookie and authorization headers when the upstream
 * shares a host with the app, which would silently undo the request allowlist,
 * so the handler must never reach for it, and a throwing stub makes any
 * regression fail loudly instead of leaking credentials.
 */
export function createProxyEvent(options: ProxyEventOptions): ProxyEvent {
  const event = createMockEvent({
    method: options.method,
    url: options.url ?? `https://coves.social/api/proxy/${options.path}`,
    params: { path: options.path },
    headers: options.headers,
    body: options.body,
    cookies: options.cookies,
    locals: options.locals ?? unauthenticatedLocals(),
    getClientAddress: options.getClientAddress,
  })
  vi.stubGlobal(
    'fetch',
    options.upstreamFetch ??
      vi.fn(() =>
        Promise.reject(
          new Error('createProxyEvent: upstream fetch called but not stubbed'),
        ),
      ),
  )
  Object.assign(event, {
    fetch: vi.fn(() => {
      throw new Error('event.fetch must not be used for the upstream hop')
    }),
  })
  // The mock's params are a plain record; the route's are `{ path: string }`.
  return event as unknown as ProxyEvent
}

export function authenticatedLocals(
  token: string,
  instance: string,
): App.Locals {
  return {
    auth: {
      authenticated: true,
      authToken: token as SealedToken,
      account: { instance: instance as InstanceURL },
    },
  } as unknown as App.Locals
}

export function unauthenticatedLocals(): App.Locals {
  return { auth: { authenticated: false }, requestId: 'test-request-id' }
}
