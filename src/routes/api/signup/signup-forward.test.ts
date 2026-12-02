import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createMockEvent,
  type MockRequestEvent,
} from '$lib/test-utils/request-event'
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

function eventFor(path: string, rawBody: string) {
  const url = `http://localhost:5173${path}`
  return Object.assign(createMockEvent({ url, method: 'POST' }), {
    request: new Request(url, {
      method: 'POST',
      body: rawBody,
      headers: { 'Content-Type': 'application/json' },
    }),
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete publicEnv.PUBLIC_INTERNAL_INSTANCE
})

describe.each(routes)('POST $path', (route) => {
  it('posts the raw body to the AppView with JSON content type and the client address', async () => {
    const requests = upstream(() => jsonResponse(200, route.successBody))

    await route.handler(eventFor(route.path, route.rawBody))

    expect(requests).toHaveLength(1)
    const [request] = requests
    expect(request.url).toBe(route.upstreamUrl)
    expect(request.method).toBe('POST')
    expect(request.body).toBe(route.rawBody)
    expect(request.headers.get('content-type')).toBe('application/json')
    expect(request.headers.get('x-forwarded-for')).toBe('127.0.0.1')
    expect(request.headers.get('x-real-ip')).toBe('127.0.0.1')
  })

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
})
