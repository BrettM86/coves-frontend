import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createMockCookies } from '$lib/test-utils/request-event'
import { log } from '$lib/server/log'
import { sessionGenerationOf } from '$lib/server/session'
import {
  authenticatedLocals,
  createProxyEvent,
  unauthenticatedLocals,
  type ProxyEvent,
  type ProxyEventOptions,
  type UpstreamFetch,
} from './test-utils'

/**
 * Mutable env, so a test can describe a different deployment (an internal
 * plaintext upstream, a missing instance URL) without a second test file. The
 * objects are mutated in place rather than reassigned: `$lib/server/instance`
 * captures the reference at import time.
 */
const mockPrivateEnv = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
}))
const mockPublicEnv = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
}))
vi.mock('$env/dynamic/private', () => mockPrivateEnv)
vi.mock('$env/dynamic/public', () => mockPublicEnv)

/**
 * These exercise the real exported route handlers. Request/response header
 * hygiene (the allowlist, the X-Forwarded-* stamps and the response denylist)
 * is covered in depth by header-hygiene.test.ts; this file covers routing,
 * methods, path validation, CSRF and error mapping.
 */
const { GET, POST, PUT, DELETE, PATCH } = await import('./[...path]/+server')

/** The origin the app itself is served from, and so the only same-origin one. */
const APP_ORIGIN = 'https://coves.social'

function setEnv(
  publicEnv: Record<string, string | undefined>,
  privateEnv: Record<string, string | undefined> = {},
): void {
  for (const key of Object.keys(mockPublicEnv.env))
    delete mockPublicEnv.env[key]
  Object.assign(mockPublicEnv.env, publicEnv)
  for (const key of Object.keys(mockPrivateEnv.env))
    delete mockPrivateEnv.env[key]
  Object.assign(mockPrivateEnv.env, privateEnv)
}

describe('API Proxy', () => {
  let mockFetch: ReturnType<typeof vi.fn<UpstreamFetch>>

  beforeEach(() => {
    mockFetch = vi.fn<UpstreamFetch>()
    setEnv({ PUBLIC_INSTANCE_URL: APP_ORIGIN })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  /** A same-app event whose upstream hop is this test's `mockFetch`. */
  function createEvent(
    options: Omit<ProxyEventOptions, 'url' | 'upstreamFetch'>,
  ): ProxyEvent {
    return createProxyEvent({
      ...options,
      method: options.method ?? 'GET',
      url: `${APP_ORIGIN}/api/proxy/${options.path}`,
      upstreamFetch: mockFetch,
    })
  }

  /**
   * Helper to get the last call to mockFetch with proper typing
   */
  function getLastFetchCall(): [string, RequestInit & { headers: Headers }] {
    const calls = mockFetch.mock.calls
    expect(calls.length).toBeGreaterThan(0)
    const lastCall = calls[calls.length - 1]!
    return [
      lastCall[0] as string,
      lastCall[1] as RequestInit & { headers: Headers },
    ]
  }

  describe('authenticated requests', () => {
    it('keeps replacement-account saves out of an old tab’s post response without blocking guests', async () => {
      const path = 'xrpc/social.coves.community.post.get'
      const uri = 'at://did:plc:mayalin/social.coves.community.postv2/naptime'
      const viewer = { saved: true, saveVersion: 'replacement-version' }
      mockFetch.mockImplementation(async (_, init) =>
        Response.json({
          posts: [
            new Headers(init?.headers).has('Authorization')
              ? { uri, viewer }
              : { uri },
          ],
        }),
      )
      const read = (generation?: string, cookie = 'replacement') =>
        GET(
          createEvent({
            path,
            headers: generation
              ? { 'X-Coves-Session-Generation': generation }
              : {},
            cookies: createMockCookies(cookie ? { coves_session: cookie } : {}),
          }),
        )
      expect(await (await read(undefined, '')).json()).toEqual({
        posts: [{ uri }],
      })
      expect(
        await (await read(sessionGenerationOf('replacement'))).json(),
      ).toEqual({ posts: [{ uri, viewer }] })
      const stale = await read(sessionGenerationOf('previous'))
      expect(await stale.text()).not.toMatch(
        /"saved"|"saveVersion"|replacement-version/,
      )
      const guestWithCookie = await read()
      expect(guestWithCookie.status).toBe(200)
      expect(await guestWithCookie.json()).toEqual({ posts: [{ uri }] })
    })

    it.each([
      'social.coves.actor.getSaved',
      'social.coves.feed.bookmark.create',
      'social.coves.feed.bookmark.delete',
    ])('only forwards %s with a matching generation', async (nsid) => {
      setEnv({ PUBLIC_INSTANCE_URL: 'https://selected.test' })
      const read = nsid.endsWith('getSaved')
      const generation = sessionGenerationOf('replacement')
      const send = (expected?: string) =>
        (read ? GET : POST)(
          createEvent({
            path: `xrpc/${nsid}`,
            method: read ? 'GET' : 'POST',
            headers: {
              Origin: APP_ORIGIN,
              ...(expected && { 'X-Coves-Session-Generation': expected }),
            },
            cookies: createMockCookies({ coves_session: 'replacement' }),
            locals: {
              ...authenticatedLocals('replacement', 'https://selected.test'),
              sessionGeneration: generation,
            },
            body: read
              ? undefined
              : {
                  subject: 'at://did:plc:a/social.coves.community.postv2/one',
                  saveVersion: nsid.endsWith('delete') ? 'observed' : undefined,
                },
          }),
        )
      mockFetch.mockImplementation(async () => Response.json({}))
      expect((await send()).ok).toBe(false)
      const stale = await send(sessionGenerationOf('previous'))
      expect(mockFetch).not.toHaveBeenCalled()
      expect(stale.ok).toBe(false)
      expect((await send(generation)).ok).toBe(true)
      expect(getLastFetchCall()[0]).toBe(`https://selected.test/xrpc/${nsid}`)
      expect(
        getLastFetchCall()[1].headers.has('X-Coves-Session-Generation'),
      ).toBe(false)
    })

    it('forwards GET request with Authorization header', async () => {
      const mockResponse = new Response(JSON.stringify({ data: 'test' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await GET(
        createEvent({
          path: 'api/v1/feed',
          headers: { 'Content-Type': 'application/json' },
          cookies: createMockCookies({ coves_session: 'test-jwt-token' }),
        }),
      )

      expect(mockFetch).toHaveBeenCalledTimes(1)
      const [url, options] = getLastFetchCall()
      // Cookie credentials use the operator-configured upstream.
      expect(url).toBe('https://coves.social/api/v1/feed')
      expect(options.method).toBe('GET')
      expect(options.headers.get('Authorization')).toBe('Bearer test-jwt-token')
      expect(response.status).toBe(200)
    })

    it('forwards POST request with body and Authorization header', async () => {
      const mockResponse = new Response(JSON.stringify({ created: true }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await POST(
        createEvent({
          path: 'api/v1/posts',
          method: 'POST',
          headers: { Origin: APP_ORIGIN },
          body: { title: 'Test Post', content: 'Hello' },
          cookies: createMockCookies({ coves_session: 'test-jwt-token' }),
        }),
      )

      expect(mockFetch).toHaveBeenCalledTimes(1)
      const [url, options] = getLastFetchCall()
      expect(url).toBe('https://coves.social/api/v1/posts')
      expect(options.method).toBe('POST')
      expect(options.headers.get('Authorization')).toBe('Bearer test-jwt-token')
      expect(options.body).toBeDefined()
      expect(response.status).toBe(201)
    })

    it('returns response from upstream', async () => {
      const responseData = { posts: [{ id: 1, title: 'Test' }] }
      const mockResponse = new Response(JSON.stringify(responseData), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-Request-Id': 'req-123',
        },
      })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await GET(
        createEvent({
          path: 'api/v1/posts',
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      expect(response.status).toBe(200)
      expect(response.headers.get('X-Request-Id')).toBe('req-123')
      const body = await response.json()
      expect(body).toEqual(responseData)
    })
  })

  describe('session validation outages', () => {
    it.each<App.AuthErrorKind>(['network_error', 'rate_limited'])(
      'still relays the cookie credential on a write when locals report %s',
      async (authError) => {
        // hooks.server.ts skips /api/me for this route, so an outage of that
        // check can never leave a cookie-bearing write without its credential.
        // The backend decides whether the cookie is good; a 401 here is its
        // verdict, never a side effect of a failed frontend prevalidation.
        mockFetch.mockResolvedValue(
          new Response(JSON.stringify({ ok: true }), { status: 200 }),
        )

        const response = await POST(
          createEvent({
            path: 'xrpc/social.coves.interaction.createVote',
            method: 'POST',
            headers: { Origin: APP_ORIGIN, 'Content-Type': 'application/json' },
            body: { direction: 'up' },
            cookies: createMockCookies({ coves_session: 'sealed-token' }),
            locals: { ...unauthenticatedLocals(), authError },
          }),
        )

        expect(mockFetch).toHaveBeenCalledTimes(1)
        const [, options] = getLastFetchCall()
        expect(options.headers.get('Authorization')).toBe('Bearer sealed-token')
        expect(response.status).toBe(200)
      },
    )
  })

  describe('unauthenticated requests', () => {
    it('forwards request without Authorization header when no session', async () => {
      const mockResponse = new Response(JSON.stringify({ public: true }), {
        status: 200,
      })
      mockFetch.mockResolvedValue(mockResponse)

      await GET(createEvent({ path: 'api/v1/public' }))

      const [url, options] = getLastFetchCall()
      // Falls back to the operator-configured PUBLIC_INSTANCE_URL.
      expect(url).toBe('https://coves.social/api/v1/public')
      expect(options.headers.has('Authorization')).toBe(false)
    })

    it('allows public endpoints without auth', async () => {
      const mockResponse = new Response(JSON.stringify({ site: 'info' }), {
        status: 200,
      })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await GET(createEvent({ path: 'api/v1/site' }))

      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.site).toBe('info')
    })
  })

  describe('error handling', () => {
    it('returns 502 on upstream connection error', async () => {
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {})
      mockFetch.mockRejectedValue(new Error('Connection refused'))

      const response = await GET(
        createEvent({
          path: 'api/v1/data',
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      expect(response.status).toBe(502)
      const body = await response.json()
      expect(body.error).toBe('Bad Gateway')
      expect(consoleError).toHaveBeenCalledTimes(1)
    })

    it('passes through upstream error responses', async () => {
      const errorResponse = new Response(
        JSON.stringify({ error: 'Not Found', message: 'Post not found' }),
        {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        },
      )
      mockFetch.mockResolvedValue(errorResponse)

      const response = await GET(
        createEvent({
          path: 'api/v1/posts/999',
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      expect(response.status).toBe(404)
      const body = await response.json()
      expect(body.error).toBe('Not Found')
    })

    it('handles 401 responses from upstream', async () => {
      const errorResponse = new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401 },
      )
      mockFetch.mockResolvedValue(errorResponse)

      const response = await GET(
        createEvent({
          path: 'api/v1/protected',
          cookies: createMockCookies({ coves_session: 'expired-token' }),
        }),
      )

      expect(response.status).toBe(401)
    })

    it('handles 500 responses from upstream', async () => {
      const errorResponse = new Response(
        JSON.stringify({ error: 'Internal Server Error' }),
        { status: 500 },
      )
      mockFetch.mockResolvedValue(errorResponse)

      const response = await GET(createEvent({ path: 'api/v1/error' }))

      expect(response.status).toBe(500)
    })
  })

  describe('header handling', () => {
    // Full coverage of the request allowlist and response denylist lives in
    // header-hygiene.test.ts. These two are kept as cheap guards on the
    // specific headers that corrupt a proxied response when they leak.
    it('removes host header before forwarding', async () => {
      const mockResponse = new Response('OK', { status: 200 })
      mockFetch.mockResolvedValue(mockResponse)

      await GET(
        createEvent({
          path: 'api/v1/data',
          headers: { Host: 'localhost:5173' },
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      const [, options] = getLastFetchCall()
      expect(options.headers.has('Host')).toBe(false)
    })

    it('removes content-encoding from response', async () => {
      const mockResponse = new Response('compressed data', {
        status: 200,
        headers: {
          'Content-Encoding': 'gzip',
          'Content-Type': 'application/json',
        },
      })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await GET(createEvent({ path: 'api/v1/data' }))

      expect(response.headers.has('Content-Encoding')).toBe(false)
      expect(response.headers.get('Content-Type')).toBe('application/json')
    })
  })

  describe('HTTP methods', () => {
    it('handles PUT requests', async () => {
      const mockResponse = new Response(JSON.stringify({ updated: true }), {
        status: 200,
      })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await PUT(
        createEvent({
          path: 'api/v1/posts/1',
          method: 'PUT',
          headers: { Origin: APP_ORIGIN },
          body: { title: 'Updated' },
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      const [, options] = getLastFetchCall()
      expect(options.method).toBe('PUT')
      expect(response.status).toBe(200)
    })

    it('handles DELETE requests', async () => {
      const mockResponse = new Response(null, { status: 204 })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await DELETE(
        createEvent({
          path: 'api/v1/posts/1',
          method: 'DELETE',
          headers: { Origin: APP_ORIGIN },
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      const [, options] = getLastFetchCall()
      expect(options.method).toBe('DELETE')
      expect(response.status).toBe(204)
    })

    it('handles PATCH requests', async () => {
      const mockResponse = new Response(JSON.stringify({ patched: true }), {
        status: 200,
      })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await PATCH(
        createEvent({
          path: 'api/v1/posts/1',
          method: 'PATCH',
          headers: { Origin: APP_ORIGIN },
          body: { title: 'Patched' },
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      const [, options] = getLastFetchCall()
      expect(options.method).toBe('PATCH')
      expect(response.status).toBe(200)
    })
  })

  describe('instance routing', () => {
    it('uses the configured internal upstream even when locals name another instance', async () => {
      setEnv({
        PUBLIC_INSTANCE_URL: APP_ORIGIN,
        PUBLIC_INTERNAL_INSTANCE: 'upstream.example.test',
      })
      const mockResponse = new Response('OK', { status: 200 })
      mockFetch.mockResolvedValue(mockResponse)

      await GET(
        createEvent({
          path: 'api/v1/data',
          cookies: createMockCookies({ coves_session: 'token' }),
          locals: authenticatedLocals(
            'different-local-token',
            'custom.instance.com',
          ),
        }),
      )

      const [url, options] = getLastFetchCall()
      expect(url).toBe('https://upstream.example.test/api/v1/data')
      expect(options.headers.get('authorization')).toBe('Bearer token')
    })

    it('uses the configured default instance without a session cookie', async () => {
      const mockResponse = new Response('OK', { status: 200 })
      mockFetch.mockResolvedValue(mockResponse)

      await GET(createEvent({ path: 'api/v1/data' }))

      const [url] = getLastFetchCall()
      expect(url).toBe('https://coves.social/api/v1/data')
    })
  })

  describe('path traversal security', () => {
    it('rejects paths with ../ traversal attempts', async () => {
      const response = await GET(createEvent({ path: '../../../etc/passwd' }))

      // Should return 400 Bad Request and NOT call fetch
      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
      const body = await response.json()
      expect(body.error).toBe('Bad Request')
      expect(body.message).toContain('Invalid path')
    })

    it('rejects URL-encoded traversal attempts (..%2F)', async () => {
      // SvelteKit decodes the path before it reaches params, so the decoded
      // form is what the handler must reject.
      const response = await GET(createEvent({ path: '../../etc/passwd' }))

      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('rejects paths with encoded traversal in the middle', async () => {
      const response = await GET(
        createEvent({ path: 'api/v1/../../../etc/passwd' }),
      )

      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('rejects paths with backslash traversal (Windows-style)', async () => {
      const response = await GET(createEvent({ path: '..\\..\\etc\\passwd' }))

      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('rejects paths with mixed traversal techniques', async () => {
      const response = await GET(
        createEvent({ path: 'api/../v1/../../secret' }),
      )

      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('rejects double-encoded traversal attempts (..%252F)', async () => {
      // Double-encoded: %25 = %, so ..%252F decodes once to ..%2F
      const response = await GET(createEvent({ path: '..%2F..%2Fetc' }))

      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('rejects paths with null bytes', async () => {
      const response = await GET(createEvent({ path: 'api/v1/data\x00.json' }))

      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('allows legitimate paths with dots in filenames', async () => {
      const mockResponse = new Response('OK', { status: 200 })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await GET(createEvent({ path: 'api/v1/file.json' }))

      expect(response.status).toBe(200)
      expect(mockFetch).toHaveBeenCalledTimes(1)
      const [url] = getLastFetchCall()
      expect(url).toBe('https://coves.social/api/v1/file.json')
    })

    it('allows paths with single dots (current directory)', async () => {
      const mockResponse = new Response('OK', { status: 200 })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await GET(createEvent({ path: 'api/./v1/data' }))

      expect(response.status).toBe(200)
      expect(mockFetch).toHaveBeenCalled()
    })

    it('allows paths with dots in domain-like segments', async () => {
      const mockResponse = new Response('OK', { status: 200 })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await GET(
        createEvent({ path: 'api/v1/users/user.name@domain.com' }),
      )

      expect(response.status).toBe(200)
      expect(mockFetch).toHaveBeenCalled()
    })

    it('rejects paths that would escape the API root after normalization', async () => {
      const response = await GET(
        createEvent({ path: 'api/v1/../../../../root' }),
      )

      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('rejects paths with protocol injection attempts', async () => {
      const response = await GET(
        createEvent({ path: 'http://evil.com/malicious' }),
      )

      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('rejects paths with javascript protocol', async () => {
      const response = await GET(createEvent({ path: 'javascript:alert(1)' }))

      expect(response.status).toBe(400)
      expect(mockFetch).not.toHaveBeenCalled()
    })
  })

  describe('upstream scheme policy', () => {
    /**
     * The rule itself (`isUpstreamSchemeAllowed`) is unit-tested in
     * src/lib/app/state/instance/resolve.test.ts. What is asserted here is the
     * non-production side of the gate: a plaintext instance is proxied as
     * configured rather than silently rewritten to https.
     */
    it('allows HTTP URLs in development/test environment', async () => {
      setEnv({
        PUBLIC_INSTANCE_URL: APP_ORIGIN,
        PUBLIC_INTERNAL_INSTANCE: 'http://localhost:8080',
      })
      const mockResponse = new Response('OK', { status: 200 })
      mockFetch.mockResolvedValue(mockResponse)

      const response = await GET(
        createEvent({
          path: 'api/v1/data',
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      expect(response.status).toBe(200)
      const [url] = getLastFetchCall()
      expect(url).toBe('http://localhost:8080/api/v1/data')
    })
  })

  describe('production scheme gate', () => {
    // In production a plaintext upstream is a downgrade an attacker on the
    // path can read and rewrite, so it is refused — unless the operator has
    // named one specific private-network origin as the exception.
    beforeEach(() => {
      vi.stubEnv('PROD', true)
    })

    it('refuses a plaintext upstream that was not opted in', async () => {
      setEnv({ PUBLIC_INSTANCE_URL: 'http://localhost:8080' })

      const response = await GET(createEvent({ path: 'api/v1/data' }))

      expect(response.status).toBe(400)
      const body = await response.json()
      expect(body.message).toBe('HTTP URLs are not allowed in production')
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('allows the plaintext internal origin the operator opted in', async () => {
      setEnv(
        {
          PUBLIC_INSTANCE_URL: APP_ORIGIN,
          PUBLIC_INTERNAL_INSTANCE: 'http://appview:8080',
        },
        { ALLOW_HTTP_INTERNAL_INSTANCE: 'true' },
      )
      mockFetch.mockResolvedValue(new Response('OK', { status: 200 }))

      const response = await GET(
        createEvent({
          path: 'api/v1/data',
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      expect(response.status).toBe(200)
      const [url] = getLastFetchCall()
      expect(url).toBe('http://appview:8080/api/v1/data')
    })
  })

  describe('CSRF origin validation', () => {
    it('rejects cross-origin POST requests with 403', async () => {
      const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const response = await POST(
        createEvent({
          path: 'api/v1/posts',
          method: 'POST',
          headers: { Origin: 'https://evil.example.com' },
          body: { title: 'forged' },
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      expect(response.status).toBe(403)
      const body = await response.json()
      expect(body.error).toBe('Forbidden')
      // The forged request must never reach the upstream backend
      expect(mockFetch).not.toHaveBeenCalled()
      expect(consoleWarn).toHaveBeenCalledTimes(1)
    })

    it('rejects cross-origin requests identified only by Referer', async () => {
      const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const response = await DELETE(
        createEvent({
          path: 'api/v1/posts',
          method: 'DELETE',
          headers: { Referer: 'https://evil.example.com/attack-page' },
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      expect(response.status).toBe(403)
      expect(mockFetch).not.toHaveBeenCalled()
      expect(consoleWarn).toHaveBeenCalledTimes(1)
    })

    it('allows same-origin POST requests', async () => {
      mockFetch.mockResolvedValue(new Response('OK', { status: 200 }))

      const response = await POST(
        createEvent({
          path: 'api/v1/posts',
          method: 'POST',
          headers: { Origin: APP_ORIGIN },
          body: { title: 'legit' },
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      expect(response.status).toBe(200)
      expect(mockFetch).toHaveBeenCalledTimes(1)
    })

    it('allows POST requests with no Origin or Referer header', async () => {
      // Some browsers/clients strip these headers; rejecting would break them
      mockFetch.mockResolvedValue(new Response('OK', { status: 200 }))

      const response = await POST(
        createEvent({
          path: 'api/v1/posts',
          method: 'POST',
          body: { title: 'no-origin client' },
          cookies: createMockCookies({ coves_session: 'token' }),
        }),
      )

      expect(response.status).toBe(200)
    })

    it('does not block cross-origin GET requests', async () => {
      // Reads are safe; only state-changing methods need origin validation
      mockFetch.mockResolvedValue(new Response('OK', { status: 200 }))

      const response = await GET(
        createEvent({
          path: 'api/v1/feed',
          headers: { Origin: 'https://other.example.com' },
        }),
      )

      expect(response.status).toBe(200)
    })
  })

  describe('request body size limits', () => {
    const UPLOAD_PATH = 'xrpc/social.coves.media.uploadImage'
    const UPDATE_PROFILE_PATH = 'xrpc/social.coves.actor.updateProfile'
    const POST_CREATE_PATH = 'xrpc/social.coves.community.post.create'

    /**
     * Deterministic bytes that do not repeat at a glance, so a truncated,
     * padded or re-encoded body cannot compare equal to the original.
     */
    function patternedBytes(length: number): Uint8Array<ArrayBuffer> {
      const bytes = new Uint8Array(length)
      for (let index = 0; index < length; index++) {
        bytes[index] = (index * 31 + 7) % 251
      }
      return bytes
    }

    /**
     * A same-origin, signed-in POST carrying a raw body. createEvent's `body`
     * is JSON-serialized, so the request is replaced with one built here.
     */
    function createRawBodyEvent(
      path: string,
      request: Request | { body: BodyInit; headers: Record<string, string> },
    ): ProxyEvent {
      const event = createEvent({
        path,
        method: 'POST',
        cookies: createMockCookies({ coves_session: 'token' }),
      })
      Object.assign(event, {
        request:
          request instanceof Request
            ? request
            : new Request(`${APP_ORIGIN}/api/proxy/${path}`, {
                method: 'POST',
                body: request.body,
                headers: { Origin: APP_ORIGIN, ...request.headers },
              }),
      })
      return event
    }

    /** The bytes the upstream fetch was given as its body. */
    async function forwardedBytes(): Promise<Uint8Array> {
      const [, init] = getLastFetchCall()
      return new Uint8Array(await new Response(init.body).arrayBuffer())
    }

    function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
      return Buffer.from(left).equals(Buffer.from(right))
    }

    describe('image upload cap', () => {
      interface OversizedUploadCase {
        name: string
        bodyLength: number
        headers: Record<string, string>
      }

      it.each<OversizedUploadCase>([
        {
          name: 'a declared Content-Length over the cap with a small body',
          bodyLength: 16,
          headers: { 'Content-Length': '10000001' },
        },
        {
          name: 'an undeclared body over the cap',
          bodyLength: 10_000_001,
          headers: {},
        },
        {
          name: 'a body over the cap with an understated Content-Length',
          bodyLength: 10_000_001,
          headers: { 'Content-Length': '1024' },
        },
      ])('rejects $name with 413 ImageTooLarge', async (testCase) => {
        mockFetch.mockResolvedValue(new Response('{}', { status: 200 }))

        const response = await POST(
          createRawBodyEvent(UPLOAD_PATH, {
            body: patternedBytes(testCase.bodyLength),
            headers: { 'Content-Type': 'image/jpeg', ...testCase.headers },
          }),
        )

        expect(response.status).toBe(413)
        expect((await response.json()).error).toBe('ImageTooLarge')
        expect(mockFetch).not.toHaveBeenCalled()
      })

      it('forwards an image of exactly 10,000,000 bytes unchanged', async () => {
        mockFetch.mockResolvedValue(new Response('{}', { status: 200 }))
        const image = patternedBytes(10_000_000)

        const response = await POST(
          createRawBodyEvent(UPLOAD_PATH, {
            body: image,
            headers: {
              'Content-Type': 'image/jpeg',
              'Content-Length': '10000000',
            },
          }),
        )

        expect(response.status).toBe(200)
        expect(mockFetch).toHaveBeenCalledTimes(1)
        const [, init] = getLastFetchCall()
        expect(init.headers.get('content-type')).toBe('image/jpeg')
        const forwarded = await forwardedBytes()
        expect(forwarded.length).toBe(10_000_000)
        expect(sameBytes(forwarded, image)).toBe(true)
      })
    })

    describe('upstream timeouts', () => {
      /** Distinct signals per duration, so the one fetch got names its budget. */
      function stubTimeoutSignals(): Map<number, AbortSignal> {
        const signals = new Map<number, AbortSignal>()
        vi.spyOn(AbortSignal, 'timeout').mockImplementation((milliseconds) => {
          const signal = new AbortController().signal
          signals.set(milliseconds, signal)
          return signal
        })
        return signals
      }

      it.each([
        {
          name: 'an image upload',
          path: UPLOAD_PATH,
          contentType: 'image/jpeg',
          milliseconds: 120_000,
        },
        {
          name: 'a post create',
          path: POST_CREATE_PATH,
          contentType: 'application/json',
          milliseconds: 30_000,
        },
      ])('gives $name a $milliseconds ms upstream budget', async (testCase) => {
        const signals = stubTimeoutSignals()
        mockFetch.mockResolvedValue(new Response('{}', { status: 200 }))

        await POST(
          createRawBodyEvent(testCase.path, {
            body: patternedBytes(64),
            headers: { 'Content-Type': testCase.contentType },
          }),
        )

        const [, init] = getLastFetchCall()
        const expectedSignal = signals.get(testCase.milliseconds)
        expect(expectedSignal).toBeInstanceOf(AbortSignal)
        expect(init.signal).toBe(expectedSignal)
      })

      it('maps an upload that times out upstream to 504 Gateway Timeout', async () => {
        const consoleError = vi
          .spyOn(console, 'error')
          .mockImplementation(() => {})
        mockFetch.mockRejectedValue(
          new DOMException('The operation timed out.', 'TimeoutError'),
        )

        const response = await POST(
          createRawBodyEvent(UPLOAD_PATH, {
            body: patternedBytes(64),
            headers: { 'Content-Type': 'image/jpeg' },
          }),
        )

        expect(response.status).toBe(504)
        expect((await response.json()).error).toBe('Gateway Timeout')
        expect(consoleError).toHaveBeenCalledTimes(1)
      })
    })

    describe('routes without a proxy cap', () => {
      it.each([
        { name: '1.5 MB', bodyLength: 1_500_000 },
        { name: '10,000,001 bytes', bodyLength: 10_000_001 },
      ])('forwards a $name post create intact', async (testCase) => {
        mockFetch.mockResolvedValue(new Response('{}', { status: 200 }))
        const body = patternedBytes(testCase.bodyLength)

        const response = await POST(
          createRawBodyEvent(POST_CREATE_PATH, {
            body,
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': String(testCase.bodyLength),
            },
          }),
        )

        expect(response.status).toBe(200)
        expect(mockFetch).toHaveBeenCalledTimes(1)
        const forwarded = await forwardedBytes()
        expect(forwarded.length).toBe(testCase.bodyLength)
        expect(sameBytes(forwarded, body)).toBe(true)
      })
    })

    describe('body over the server body size limit', () => {
      /**
       * A request whose body read fails the way adapter-node's does past
       * BODY_SIZE_LIMIT: with a SvelteKitError carrying status 413.
       */
      function oversizedBodyRequest(path: string, contentType: string) {
        return failingBodyRequest(path, contentType, () =>
          Object.assign(
            new Error('request body size exceeded BODY_SIZE_LIMIT of 524288'),
            { status: 413 },
          ),
        )
      }

      /** A request whose every body read rejects with `makeError()`. */
      function failingBodyRequest(
        path: string,
        contentType: string,
        makeError: () => Error,
      ) {
        const request = new Request(`${APP_ORIGIN}/api/proxy/${path}`, {
          method: 'POST',
          body: 'x',
          headers: { Origin: APP_ORIGIN, 'Content-Type': contentType },
        })
        const rejectRead = () => Promise.reject(makeError())
        for (const reader of ['blob', 'arrayBuffer', 'bytes', 'text']) {
          Object.defineProperty(request, reader, { value: rejectRead })
        }
        return request
      }

      it.each([
        {
          name: 'an image upload',
          path: UPLOAD_PATH,
          contentType: 'image/jpeg',
          error: 'ImageTooLarge',
        },
        {
          name: 'a profile update',
          path: UPDATE_PROFILE_PATH,
          contentType: 'application/json',
          error: 'PayloadTooLarge',
        },
      ])(
        'answers $name with 413 $error and no upstream call',
        async (testCase) => {
          const consoleWarn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => {})
          mockFetch.mockResolvedValue(new Response('{}', { status: 200 }))

          const response = await POST(
            createRawBodyEvent(
              testCase.path,
              oversizedBodyRequest(testCase.path, testCase.contentType),
            ),
          )

          expect(response.status).toBe(413)
          expect((await response.json()).error).toBe(testCase.error)
          expect(mockFetch).not.toHaveBeenCalled()
          expect(consoleWarn).toHaveBeenCalledTimes(1)
        },
      )

      it('logs a warning when the body exceeds BODY_SIZE_LIMIT', async () => {
        const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
        mockFetch.mockResolvedValue(new Response('{}', { status: 200 }))

        const response = await POST(
          createRawBodyEvent(
            UPLOAD_PATH,
            oversizedBodyRequest(UPLOAD_PATH, 'image/jpeg'),
          ),
        )

        expect(response.status).toBe(413)
        expect(warn).toHaveBeenCalledTimes(1)
        expect(warn).toHaveBeenCalledWith(
          '[proxy] request body over BODY_SIZE_LIMIT',
          expect.objectContaining({
            method: 'POST',
            path: `/${UPLOAD_PATH}`,
          }),
          expect.objectContaining({ status: 413 }),
        )
      })

      it.each([
        {
          name: 'a connection reset',
          makeError: () =>
            Object.assign(new Error('aborted'), { code: 'ECONNRESET' }),
        },
        {
          name: 'an error with a non-413 status',
          makeError: () =>
            Object.assign(new Error('bad request body'), { status: 400 }),
        },
      ])('maps a body read failure from $name to 502', async (testCase) => {
        const error = vi.spyOn(log, 'error').mockImplementation(() => {})
        mockFetch.mockResolvedValue(new Response('{}', { status: 200 }))

        const response = await POST(
          createRawBodyEvent(
            UPLOAD_PATH,
            failingBodyRequest(UPLOAD_PATH, 'image/jpeg', testCase.makeError),
          ),
        )

        expect(response.status).toBe(502)
        expect(mockFetch).not.toHaveBeenCalled()
        expect(error).toHaveBeenCalled()
      })
    })
  })
})
