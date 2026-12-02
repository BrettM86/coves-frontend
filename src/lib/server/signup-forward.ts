import { json, type RequestEvent } from '@sveltejs/kit'
import { stampClientAddress } from '$lib/server/client-address'
import { upstreamInstanceUrl } from '$lib/server/instance'

/**
 * Forwards a signup request's raw JSON body to an AppView procedure and
 * answers with the upstream status, body and content type unchanged — the
 * plain-text 429 from the per-IP limiter included. The body carries an email
 * and password, so it is never logged. The client address is stamped because
 * the AppView rate-limits signup per caller.
 */
export async function forwardSignup(
  {
    request,
    getClientAddress,
  }: Pick<RequestEvent, 'request' | 'getClientAddress'>,
  procedure: string,
): Promise<Response> {
  const body = await request.text()
  const headers = new Headers({ 'Content-Type': 'application/json' })
  stampClientAddress(headers, getClientAddress, 'signup')

  let upstream: Response
  let upstreamBody: ArrayBuffer
  try {
    upstream = await fetch(`${upstreamInstanceUrl()}/xrpc/${procedure}`, {
      method: 'POST',
      headers,
      body,
    })
    upstreamBody = await upstream.arrayBuffer()
  } catch {
    return json({ error: 'UpstreamFailure' }, { status: 502 })
  }

  const responseHeaders = new Headers({ 'Cache-Control': 'private, no-store' })
  const contentType = upstream.headers.get('content-type')
  if (contentType !== null) responseHeaders.set('Content-Type', contentType)
  return new Response(upstreamBody, {
    status: upstream.status,
    headers: responseHeaders,
  })
}
