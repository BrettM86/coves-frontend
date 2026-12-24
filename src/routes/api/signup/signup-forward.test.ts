import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createMockEvent,
  type MockRequestEvent,
} from '$lib/test-utils/request-event'
import { log } from '$lib/server/log'
import { POST as postEmailCode } from './email-code/+server'
import { POST as postAccount } from './account/+server'

const publicEnv = vi.hoisted((): Record<string, string | undefined> => ({
  PUBLIC_INSTANCE_URL: 'http://appview.test',
}))
vi.mock('$env/dynamic/private', () => ({ env: {} }))
vi.mock('$env/dynamic/public', () => ({ env: publicEnv }))

interface CapturedRequest {
  url: string
  method: string
  headers: Headers
  body: string
}

function upstream(response: () => Response): CapturedRequest[] {
  const requests: CapturedRequest[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      requests.push({
        url: request.url,
        method: request.method,
        headers: request.headers,
        body: await request.text(),
      })
      return response()
    }),
  )
  return requests
}

function jsonResponse(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

type Handler = (event: MockRequestEvent) => Promise<Response>

const routes: ReadonlyArray<{
  path: string
  handler: Handler
  rawBody: string
  upstreamUrl: string
  internalUrl: string
  successBody: string
  errorBody: string
}> = [
  {
    handler: postEmailCode as Handler,
    path: '/api/signup/email-code',
    rawBody: '{"email":  "alice@example.test", "turnstileToken":"tok-1"}',
    upstreamUrl:
      'http://appview.test/xrpc/social.coves.actor.requestSignupEmailCode',
    internalUrl:
      'http://internal.test/xrpc/social.coves.actor.requestSignupEmailCode',
    successBody: '{"signupTicket":"ticket-1","verification":"codeSent"}',
    errorBody: '{"error":"InvalidEmail","message":"bad address"}',
  },
  {
    handler: postAccount as Handler,
    path: '/api/signup/account',
    rawBody:
      '{"handle":"alice.coves.social",  "email":"alice@example.test","password":"hunter22","acceptedTermsVersion":"2026-11-14","signupTicket":"ticket-1","emailCode":"123456"}',
    upstreamUrl: 'http://appview.test/xrpc/social.coves.actor.createAccount',
    internalUrl: 'http://internal.test/xrpc/social.coves.actor.createAccount',
    successBody: '{"did":"did:plc:alice","handle":"alice.coves.social"}',
    errorBody: '{"error":"HandleNotAvailable","message":"taken"}',
  },
]

function eventFor(
  path: string,
  rawBody: BodyInit,
  headers: Record<string, string> = { 'Content-Type': 'application/json' },
) {
  const url = `http://localhost:5173${path}`
  return Object.assign(createMockEvent({ url, method: 'POST' }), {
    request: new Request(url, {
      method: 'POST',
      body: rawBody,
      headers,
    }),
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  delete publicEnv.PUBLIC_INTERNAL_INSTANCE
  publicEnv.PUBLIC_INSTANCE_URL = 'http://appview.test'
})

/** Every argument of every call, as text, to search for leaked values. */
function loggedText(spy: { mock: { calls: unknown[][] } }): string {
  return spy.mock.calls
    .flat()
    .map((argument) =>
      argument instanceof Error
        ? `${argument.name}: ${argument.message} ${argument.stack ?? ''}`
        : JSON.stringify(argument),
    )
    .join('\n')
}

/** Values from the signup bodies that must never reach a log line. */
const SECRETS = [
  'alice@example.test',
  'hunter22',
  'ticket-1',
  '123456',
  'tok-1',
]

describe.each(routes)('POST $path', (route) => {
  it('posts the raw body to the AppView with JSON content type and the client address', async () => {
    const requests = upstream(() => jsonResponse(200, route.successBody))

    await route.handler(
      eventFor(route.path, route.rawBody, {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      }),
    )

    expect(requests).toHaveLength(1)
    const [request] = requests
    expect(request.url).toBe(route.upstreamUrl)
    expect(request.method).toBe('POST')
    expect(request.body).toBe(route.rawBody)
    expect(request.headers.get('content-type')).toBe('application/json')
    expect(request.headers.get('x-forwarded-for')).toBe('127.0.0.1')
    expect(request.headers.get('x-real-ip')).toBe('127.0.0.1')
  })

  it.each<{
    shape: string
    body: BodyInit
    headers: Record<string, string>
  }>([
    {
      shape: 'a JSON body',
      body: route.rawBody,
      headers: { 'Content-Type': 'application/json' },
    },
    {
      // Bytes, because Request adds text/plain to a string body.
      shape: 'no Content-Type',
      body: new TextEncoder().encode(route.rawBody),
      headers: {},
    },
  ])(
    'refuses a cross-origin POST with $shape, unread and unforwarded',
    async ({ body, headers }) => {
      const requests = upstream(() => jsonResponse(200, route.successBody))
      const event = eventFor(route.path, body, {
        ...headers,
        Origin: 'https://evil.example',
      })

      const response = await route.handler(event)

      expect(response.status).toBe(403)
      expect(await response.text()).toBe(
        '{"error":"Cross-origin requests not allowed"}',
      )
      expect(requests).toEqual([])
      expect(event.request.bodyUsed).toBe(false)
    },
  )

  it('prefers PUBLIC_INTERNAL_INSTANCE for the upstream URL', async () => {
    publicEnv.PUBLIC_INTERNAL_INSTANCE = 'http://internal.test'
    const requests = upstream(() => jsonResponse(200, route.successBody))

    await route.handler(eventFor(route.path, route.rawBody))

    expect(requests.map((request) => request.url)).toEqual([route.internalUrl])
  })

  it.each([
    { status: 200, kind: 'success' as const },
    { status: 400, kind: 'error' as const },
  ])(
    'passes an upstream $status JSON response back unchanged',
    async ({ status, kind }) => {
      const body = kind === 'success' ? route.successBody : route.errorBody
      upstream(() => jsonResponse(status, body))

      const response = await route.handler(eventFor(route.path, route.rawBody))

      expect(response.status).toBe(status)
      expect(await response.text()).toBe(body)
    },
  )

  it('passes a plain-text 429 back with its status, body and content type', async () => {
    upstream(
      () =>
        new Response('Rate limit exceeded', {
          status: 429,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
    )

    const response = await route.handler(eventFor(route.path, route.rawBody))

    expect(response.status).toBe(429)
    expect(response.headers.get('content-type')).toBe(
      'text/plain; charset=utf-8',
    )
    expect(await response.text()).toBe('Rate limit exceeded')
  })

  it('answers 502 UpstreamFailure when the AppView cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('fetch failed'))),
    )

    const response = await route.handler(eventFor(route.path, route.rawBody))

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'UpstreamFailure' })
  })
  it('in production refuses a plaintext upstream without contacting it, logging once', async () => {
    vi.stubEnv('PROD', true)
    const requests = upstream(() => jsonResponse(200, route.successBody))
    const error = vi.spyOn(log, 'error').mockImplementation(() => {})

    const response = await route.handler(eventFor(route.path, route.rawBody))

    expect(requests).toEqual([])
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'UpstreamFailure' })
    expect(error).toHaveBeenCalledOnce()
    for (const secret of SECRETS)
      expect(loggedText(error)).not.toContain(secret)
  })

  it('answers 500 InternalServerError and logs when no upstream is configured', async () => {
    delete publicEnv.PUBLIC_INSTANCE_URL
    const requests = upstream(() => jsonResponse(200, route.successBody))
    const error = vi.spyOn(log, 'error').mockImplementation(() => {})

    const response = await route.handler(eventFor(route.path, route.rawBody))

    expect(requests).toEqual([])
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'InternalServerError' })
    expect(error).toHaveBeenCalled()
  })

  it('gives the upstream fetch a 30 s timeout', async () => {
    const signals = new Map<number, AbortSignal>()
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((milliseconds) => {
      const signal = new AbortController().signal
      signals.set(milliseconds, signal)
      return signal
    })
    const init = vi.fn<(init?: RequestInit) => void>()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, options?: RequestInit) => {
        init(options)
        return jsonResponse(200, route.successBody)
      }),
    )

    await route.handler(eventFor(route.path, route.rawBody))

    expect(signals.get(30_000)).toBeInstanceOf(AbortSignal)
    expect(init.mock.calls[0]?.[0]?.signal).toBe(signals.get(30_000))
  })

  it('answers 504 UpstreamTimeout when the AppView times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.reject(
          new DOMException('The operation timed out.', 'TimeoutError'),
        ),
      ),
    )
    vi.spyOn(log, 'error').mockImplementation(() => {})

    const response = await route.handler(eventFor(route.path, route.rawBody))

    expect(response.status).toBe(504)
    expect(await response.json()).toEqual({ error: 'UpstreamTimeout' })
  })

  it('logs a network failure with the procedure name and none of the body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('fetch failed'))),
    )
    const error = vi.spyOn(log, 'error').mockImplementation(() => {})

    const response = await route.handler(eventFor(route.path, route.rawBody))

    expect(response.status).toBe(502)
    expect(error).toHaveBeenCalledOnce()
    const procedure = route.upstreamUrl.slice(
      route.upstreamUrl.lastIndexOf('/') + 1,
    )
    expect(loggedText(error)).toContain(procedure)
    for (const secret of SECRETS)
      expect(loggedText(error)).not.toContain(secret)
  })
  it('refuses upstream redirects', async () => {
    const init = vi.fn<(init?: RequestInit) => void>()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, options?: RequestInit) => {
        init(options)
        return jsonResponse(200, route.successBody)
      }),
    )

    await route.handler(eventFor(route.path, route.rawBody))

    expect(init.mock.calls[0]?.[0]?.redirect).toBe('error')
  })

  it('calls a trailing-slash upstream without a double slash', async () => {
    publicEnv.PUBLIC_INSTANCE_URL = 'http://appview.test/'
    const requests = upstream(() => jsonResponse(200, route.successBody))

    await route.handler(eventFor(route.path, route.rawBody))

    expect(requests.map((request) => request.url)).toEqual([route.upstreamUrl])
  })

  it.each([
    { status: 200, kind: 'success' as const },
    { status: 400, kind: 'error' as const },
  ])(
    'T6 answers an upstream $status with Cache-Control: private, no-store',
    async ({ status, kind }) => {
      const body = kind === 'success' ? route.successBody : route.errorBody
      upstream(() => jsonResponse(status, body))

      const response = await route.handler(eventFor(route.path, route.rawBody))

      expect(response.headers.get('cache-control')).toBe('private, no-store')
    },
  )
})
