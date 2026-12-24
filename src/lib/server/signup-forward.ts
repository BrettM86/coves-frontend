import { json, type RequestEvent } from '@sveltejs/kit'
import { normalizeInstanceUrl } from '$lib/app/state/instance/resolve'
import { stampClientAddress } from '$lib/server/client-address'
import { validateRequestOrigin } from '$lib/server/csrf'
import {
  upstreamInstanceUrl,
  upstreamSchemeAllowed,
} from '$lib/server/instance'
import { log } from '$lib/server/log'

const UPSTREAM_TIMEOUT_MS = 30_000

/**
 * Forwards a signup request's raw JSON body to an AppView procedure and
 * answers with the upstream status, body and content type unchanged — the
 * plain-text 429 from the per-IP limiter included. A cross-origin request is
 * refused with a 403 before its body is read. The body carries an email and
 * password, so it is never logged.
 * The client address is stamped because the AppView rate-limits signup per
 * caller. Redirects are refused, so the body never follows one elsewhere.
 */
export async function forwardSignup(
  {
    request,
    getClientAddress,
    url,
  }: Pick<RequestEvent, 'request' | 'getClientAddress' | 'url'>,
  procedure: string,
): Promise<Response> {
  const context = { method: 'POST', path: `/xrpc/${procedure}` }

  const originResult = validateRequestOrigin(request, url.origin)
  if (!originResult.valid) {
    log.warn(
      `[signup] Cross-origin request blocked: ${originResult.reason}`,
      context,
    )
    return json({ error: 'Cross-origin requests not allowed' }, { status: 403 })
  }

  let baseUrl: string | null
  try {
    baseUrl = normalizeInstanceUrl(upstreamInstanceUrl())
  } catch (error) {
    log.error('[signup] upstream instance unresolved', context, error)
    baseUrl = null
  }
  if (baseUrl === null)
    return json({ error: 'InternalServerError' }, { status: 500 })

  if (import.meta.env.PROD && !upstreamSchemeAllowed(baseUrl)) {
    log.error('[signup] plaintext upstream refused in production', context)
    return json({ error: 'UpstreamFailure' }, { status: 502 })
  }

  const body = await request.text()
  const headers = new Headers({ 'Content-Type': 'application/json' })
  stampClientAddress(headers, getClientAddress, 'signup')

  let upstream: Response
  let upstreamBody: ArrayBuffer
  try {
    upstream = await fetch(`${baseUrl.replace(/\/$/, '')}/xrpc/${procedure}`, {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    })
    upstreamBody = await upstream.arrayBuffer()
  } catch (error) {
    log.error(`[signup] ${procedure} upstream failed`, context, error)
    // Timeout aborts are named 'TimeoutError' across runtimes.
    const timedOut = error instanceof Error && error.name === 'TimeoutError'
    return timedOut
      ? json({ error: 'UpstreamTimeout' }, { status: 504 })
      : json({ error: 'UpstreamFailure' }, { status: 502 })
  }

  const responseHeaders = new Headers({ 'Cache-Control': 'private, no-store' })
  const contentType = upstream.headers.get('content-type')
  if (contentType !== null) responseHeaders.set('Content-Type', contentType)
  return new Response(upstreamBody, {
    status: upstream.status,
    headers: responseHeaders,
  })
}
