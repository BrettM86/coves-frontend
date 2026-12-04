import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SignupFlow,
  looksLikeEmail,
  disallowedHandleCharacters,
  type HandleAvailabilityResult,
  type SignupDeps,
} from './flow.svelte'

interface RecordedRequest {
  method: string
  url: string
  body: unknown
}

type Reply = Response | 'reject' | Promise<Response>

const EMAIL_CODE = 'POST /api/signup/email-code'
const ACCOUNT = 'POST /api/signup/account'
const LOGIN = 'POST /api/auth/login'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function text(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain' },
  })
}

const codeSent = (ticket: string) =>
  json(200, { signupTicket: ticket, verification: 'codeSent' })
const skipped = (ticket: string) =>
  json(200, { signupTicket: ticket, verification: 'skipped' })
const created = () =>
  json(200, { did: 'did:plc:alice', handle: 'alice.coves.social' })
const loginRedirect = () =>
  json(200, {
    redirectUrl: 'https://coves.example/oauth/login?handle=alice.coves.social',
  })

/**
 * Fake same-origin fetch: routes by "METHOD path", answers each route from a
 * queue of replies in order, and records every request with its parsed JSON
 * body. An unqueued request fails loudly.
 */
function fakeFetch() {
  const requests: RecordedRequest[] = []
  const queues = new Map<string, Reply[]>()
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const raw = init?.body
    requests.push({
      method,
      url,
      body: typeof raw === 'string' ? JSON.parse(raw) : raw,
    })
    const reply = queues.get(`${method} ${url}`)?.shift()
    if (reply === undefined)
      throw new Error(`unexpected request ${method} ${url}`)
    if (reply === 'reject') throw new TypeError('Failed to fetch')
    return await reply
  })
  const reply = (route: string, ...replies: Reply[]) => {
    queues.set(route, [...(queues.get(route) ?? []), ...replies])
  }
  return { fetch, requests, reply }
}

function setup(overrides: Partial<SignupDeps> = {}) {
  const net = fakeFetch()
  const checkAvailability = vi.fn<
    (handle: string) => Promise<HandleAvailabilityResult>
  >(async () => ({ available: true }))
  const navigate = vi.fn<(url: string) => void>()
  const flow = new SignupFlow({
    fetch: net.fetch as unknown as typeof fetch,
    checkAvailability,
    navigate,
    handleSuffix: '.coves.social',
    instance: 'https://coves.example',
    instanceOrigin: 'https://coves.example',
    redirect: '/c/news',
    mobileRedirectUri: null,
    ...overrides,
  })
  return { flow, net, checkAvailability, navigate }
}

type Harness = ReturnType<typeof setup>

/** Card 1 filled in as alice with an 8-character password, then Continue. */
async function fillAccount({ flow }: Harness) {
  flow.setUsername('Alice')
  flow.password = 'hunter22'
  await flow.submitAccount()
}

/** Through card 2 with terms accepted and a codeSent answer; ends on card 3. */
async function reachCodeCard(h: Harness) {
  await fillAccount(h)
  h.flow.email = 'alice@example.com'
  h.net.reply(EMAIL_CODE, codeSent('ticket-1'))
  await h.flow.requestCode('token-1')
}

/** A reply held back until the test answers it. */
function deferred() {
  let answer: (response: Response) => void = () => {}
  const promise = new Promise<Response>((resolve) => (answer = resolve))
  return { promise, answer }
}

const accountRequests = (h: Harness) =>
  h.net.requests.filter((request) => request.url === '/api/signup/account')

/** Through card 2 with terms accepted; the email-code reply is still queued. */
async function reachEmailCard(h: Harness) {
  await fillAccount(h)
  h.flow.email = 'alice@example.com'
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('B1 handle and availability', () => {
  it('builds the handle and checks it once, 400 ms after the last keystroke', async () => {
    const { flow, checkAvailability } = setup()

    flow.setUsername('A')
    await vi.advanceTimersByTimeAsync(150)
    flow.setUsername('Ali')
    await vi.advanceTimersByTimeAsync(150)
    flow.setUsername('Alice')
    await vi.advanceTimersByTimeAsync(399)

    expect(flow.handle).toBe('alice.coves.social')
    expect(checkAvailability).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)

    expect(checkAvailability).toHaveBeenCalledExactlyOnceWith(
      'alice.coves.social',
    )
  })

  it.each([
    ['available', { available: true }, { state: 'available' }],
    ['taken', { available: false, reason: 'taken' }, { state: 'taken' }],
    [
      'invalid with the server message',
      {
        available: false,
        reason: 'invalid',
        message: 'Handle segment too long',
      },
      { state: 'invalid', message: 'Handle segment too long' },
    ],
  ])('maps a %s answer', async (_name, answer, expected) => {
    const { flow, checkAvailability } = setup()
    checkAvailability.mockResolvedValue(answer)

    flow.setUsername('alice')
    await vi.advanceTimersByTimeAsync(400)

    expect(flow.availability).toEqual(expected)
  })

  it('maps a failed check to unknown', async () => {
    const { flow, checkAvailability } = setup()
    checkAvailability.mockRejectedValue(new TypeError('Failed to fetch'))

    flow.setUsername('alice')
    await vi.advanceTimersByTimeAsync(400)

    expect(flow.availability).toEqual({ state: 'unknown' })
  })

  it('ignores an earlier check that answers after a later one', async () => {
    const { flow, checkAvailability } = setup()
    let answerFirst: (result: HandleAvailabilityResult) => void = () => {}
    checkAvailability
      .mockImplementationOnce(
        () =>
          new Promise<HandleAvailabilityResult>(
            (resolve) => (answerFirst = resolve),
          ),
      )
      .mockResolvedValueOnce({ available: true })

    flow.setUsername('alice')
    await vi.advanceTimersByTimeAsync(400)
    flow.setUsername('alicia')
    await vi.advanceTimersByTimeAsync(400)
    answerFirst({ available: false, reason: 'taken' })
    await vi.advanceTimersByTimeAsync(0)

    expect(flow.handle).toBe('alicia.coves.social')
    expect(flow.availability).toEqual({ state: 'available' })
  })

  it.each([
    [
      'availability unknown',
      () => Promise.reject(new TypeError('Failed to fetch')),
    ],
    ['availability available', () => Promise.resolve({ available: true })],
  ])(
    'allows Continue with %s and an 8-character password',
    async (_name, answer) => {
      const { flow, checkAvailability } = setup()
      checkAvailability.mockImplementation(answer)

      flow.setUsername('alice')
      flow.password = 'hunter22'
      await vi.advanceTimersByTimeAsync(400)

      expect(flow.canContinueAccount).toBe(true)
    },
  )

  it('allows Continue while the check is still pending', () => {
    const { flow } = setup()

    flow.setUsername('alice')
    flow.password = 'hunter22'

    expect(flow.canContinueAccount).toBe(true)
  })

  it.each([
    [
      'the username is emptied',
      async (h: Harness) => {
        h.flow.setUsername('')
        await vi.advanceTimersByTimeAsync(400)
      },
    ],
    [
      'the handle is taken',
      async (h: Harness) => {
        h.checkAvailability.mockResolvedValueOnce({
          available: false,
          reason: 'taken',
        })
        h.flow.setUsername('bob')
        await vi.advanceTimersByTimeAsync(400)
      },
    ],
    [
      'the handle is invalid',
      async (h: Harness) => {
        h.checkAvailability.mockResolvedValueOnce({
          available: false,
          reason: 'invalid',
          message: 'Handle segment too long',
        })
        h.flow.setUsername('bob')
        await vi.advanceTimersByTimeAsync(400)
      },
    ],
    [
      'the password is 7 characters',
      async (h: Harness) => {
        h.flow.password = 'hunter2'
      },
    ],
  ])('blocks Continue once %s', async (_name, change) => {
    const h = setup()
    h.flow.setUsername('alice')
    h.flow.password = 'hunter22'
    await vi.advanceTimersByTimeAsync(400)
    expect(h.flow.canContinueAccount).toBe(true)

    await change(h)

    expect(h.flow.canContinueAccount).toBe(false)
  })
})

describe('B2 card 1 Continue', () => {
  it('moves to card 2 without a request when no ticket is held', async () => {
    const h = setup()

    await fillAccount(h)

    expect(h.flow.card).toBe(2)
    expect(h.flow.error).toBeNull()
    expect(h.net.requests).toEqual([])
  })
})

describe('B3 requestCode', () => {
  it('posts email and token', async () => {
    const h = setup()
    await fillAccount(h)
    h.flow.email = 'alice@example.com'
    h.net.reply(EMAIL_CODE, codeSent('ticket-1'))
    await h.flow.requestCode('token-1')

    expect(h.net.requests).toEqual([
      {
        method: 'POST',
        url: '/api/signup/email-code',
        body: { email: 'alice@example.com', turnstileToken: 'token-1' },
      },
    ])
  })

  it('shows card 3 when a code was sent', async () => {
    const h = setup()

    await reachCodeCard(h)

    expect(h.flow.card).toBe(3)
    expect(h.flow.error).toBeNull()
  })

  it('creates the account straight away without emailCode when verification is skipped', async () => {
    const h = setup()
    await fillAccount(h)
    h.flow.email = 'alice@example.com'
    h.net.reply(EMAIL_CODE, skipped('ticket-1'))
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, loginRedirect())

    await h.flow.requestCode('token-1')

    expect(h.net.requests).toEqual([
      {
        method: 'POST',
        url: '/api/signup/email-code',
        body: { email: 'alice@example.com', turnstileToken: 'token-1' },
      },
      {
        method: 'POST',
        url: '/api/signup/account',
        body: {
          handle: 'alice.coves.social',
          email: 'alice@example.com',
          password: 'hunter22',
          acceptedTermsVersion: '2026-11-14',
          signupTicket: 'ticket-1',
        },
      },
      {
        method: 'POST',
        url: '/api/auth/login',
        body: {
          handle: 'alice.coves.social',
          instance: 'https://coves.example',
          redirect: '/c/news',
        },
      },
    ])
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(
      'https://coves.example/oauth/login?handle=alice.coves.social',
    )
  })

  it.each([
    [
      '400 InvalidEmail',
      () => json(400, { error: 'InvalidEmail' }),
      'invalidEmail',
    ],
    [
      '403 InvalidCaptcha',
      () => json(403, { error: 'InvalidCaptcha' }),
      'captcha',
    ],
    [
      '429 RateLimitExceeded',
      () => json(429, { error: 'RateLimitExceeded' }),
      'rateLimited',
    ],
    ['plain-text 429', () => text(429, 'Rate limit exceeded'), 'rateLimited'],
    [
      '503 SignupDisabled',
      () => json(503, { error: 'SignupDisabled' }),
      'generic',
    ],
    [
      '500 InternalServerError',
      () => json(500, { error: 'InternalServerError' }),
      'generic',
    ],
  ])('keeps card 2 with %s', async (_name, response, code) => {
    const h = setup()
    await fillAccount(h)
    h.flow.email = 'alice@example.com'
    h.net.reply(EMAIL_CODE, response())

    await h.flow.requestCode('token-1')

    expect(h.flow.card).toBe(2)
    expect(h.flow.error).toMatchObject({ card: 2, code })
  })

  it('keeps card 3 with rateLimited when a resend gets a plain-text 429', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.net.reply(EMAIL_CODE, text(429, 'Rate limit exceeded'))

    await h.flow.requestCode('token-2')

    expect(h.flow.card).toBe(3)
    expect(h.flow.error).toMatchObject({ card: 3, code: 'rateLimited' })
  })
})

describe('B4 createAccount error routing', () => {
  it.each([
    [
      '400 HandleNotAvailable',
      () => json(400, { error: 'HandleNotAvailable' }),
      { card: 1, code: 'handleTaken' },
    ],
    [
      '400 InvalidHandle',
      () =>
        json(400, {
          error: 'InvalidHandle',
          message: 'Handle segment too long',
        }),
      { card: 1, code: 'handleInvalid', message: 'Handle segment too long' },
    ],
    [
      '400 WeakPassword',
      () =>
        json(400, { error: 'WeakPassword', message: 'Password is too common' }),
      { card: 1, code: 'weakPassword', message: 'Password is too common' },
    ],
    [
      '400 InvalidEmail',
      () => json(400, { error: 'InvalidEmail' }),
      { card: 2, code: 'invalidEmail' },
    ],
    [
      '400 InvalidEmailCode',
      () => json(400, { error: 'InvalidEmailCode' }),
      { card: 3, code: 'invalidCode' },
    ],
    [
      '400 ExpiredSignupTicket',
      () => json(400, { error: 'ExpiredSignupTicket' }),
      { card: 3, code: 'expiredCode' },
    ],
    [
      '400 InvalidSignupTicket',
      () => json(400, { error: 'InvalidSignupTicket' }),
      { card: 3, code: 'expiredCode' },
    ],
    [
      '409 EmailAlreadyRegistered',
      () => json(409, { error: 'EmailAlreadyRegistered' }),
      { card: 3, code: 'alreadyRegistered' },
    ],
    [
      '500 AccountSetupIncomplete',
      () => json(500, { error: 'AccountSetupIncomplete' }),
      { card: 3, code: 'setupIncomplete' },
    ],
    [
      '429 RateLimitExceeded',
      () => json(429, { error: 'RateLimitExceeded' }),
      { card: 3, code: 'rateLimited' },
    ],
    [
      'plain-text 429',
      () => text(429, 'Rate limit exceeded'),
      { card: 3, code: 'rateLimited' },
    ],
    [
      '400 AccountNotCreated',
      () => json(400, { error: 'AccountNotCreated' }),
      { card: 3, code: 'generic' },
    ],
    [
      '503 PDSUnavailable',
      () => json(503, { error: 'PDSUnavailable' }),
      { card: 3, code: 'generic' },
    ],
    [
      'a network failure',
      () => 'reject' as const,
      { card: 3, code: 'generic' },
    ],
  ])('after a code, %s', async (_name, response, expected) => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, response())

    await h.flow.submitCode()

    expect(h.net.requests.map((r) => r.url)).toEqual([
      '/api/signup/email-code',
      '/api/signup/account',
    ])
    expect(h.flow.card).toBe(expected.card)
    expect(h.flow.error).toMatchObject(expected)
    expect(h.navigate).not.toHaveBeenCalled()
  })

  it.each([
    [
      '400 ExpiredSignupTicket',
      () => json(400, { error: 'ExpiredSignupTicket' }),
      'expiredTicket',
    ],
    [
      '400 InvalidSignupTicket',
      () => json(400, { error: 'InvalidSignupTicket' }),
      'expiredTicket',
    ],
    [
      '409 EmailAlreadyRegistered',
      () => json(409, { error: 'EmailAlreadyRegistered' }),
      'alreadyRegistered',
    ],
  ])(
    'with verification skipped, %s stays on card 2',
    async (_name, response, code) => {
      const h = setup()
      await fillAccount(h)
      h.flow.email = 'alice@example.com'
      h.net.reply(EMAIL_CODE, skipped('ticket-1'))
      h.net.reply(ACCOUNT, response())

      await h.flow.requestCode('token-1')

      expect(h.net.requests.map((r) => r.url)).toEqual([
        '/api/signup/email-code',
        '/api/signup/account',
      ])
      expect(h.flow.card).toBe(2)
      expect(h.flow.error).toMatchObject({ card: 2, code })
    },
  )
})

describe('B5 fixing card 1 after a refusal', () => {
  it('resubmits createAccount with the new handle and the same ticket and code', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(400, { error: 'HandleNotAvailable' }), created())
    h.net.reply(LOGIN, loginRedirect())
    await h.flow.submitCode()
    expect(h.flow.card).toBe(1)

    h.flow.setUsername('bob')
    await h.flow.submitAccount()

    expect(h.net.requests).toEqual([
      {
        method: 'POST',
        url: '/api/signup/email-code',
        body: { email: 'alice@example.com', turnstileToken: 'token-1' },
      },
      {
        method: 'POST',
        url: '/api/signup/account',
        body: {
          handle: 'alice.coves.social',
          email: 'alice@example.com',
          password: 'hunter22',
          acceptedTermsVersion: '2026-11-14',
          signupTicket: 'ticket-1',
          emailCode: '123456',
        },
      },
      {
        method: 'POST',
        url: '/api/signup/account',
        body: {
          handle: 'bob.coves.social',
          email: 'alice@example.com',
          password: 'hunter22',
          acceptedTermsVersion: '2026-11-14',
          signupTicket: 'ticket-1',
          emailCode: '123456',
        },
      },
      {
        method: 'POST',
        url: '/api/auth/login',
        body: {
          handle: 'bob.coves.social',
          instance: 'https://coves.example',
          redirect: '/c/news',
        },
      },
    ])
    expect(h.flow.error).toBeNull()
  })
})

describe('B6 resend and change email', () => {
  it('resend stays on card 3 and the account uses the new ticket', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.net.reply(EMAIL_CODE, codeSent('ticket-2'))
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, loginRedirect())

    await h.flow.requestCode('token-2')
    expect(h.flow.card).toBe(3)
    h.flow.emailCode = '654321'
    await h.flow.submitCode()

    expect(h.net.requests.slice(1, 3)).toEqual([
      {
        method: 'POST',
        url: '/api/signup/email-code',
        body: { email: 'alice@example.com', turnstileToken: 'token-2' },
      },
      {
        method: 'POST',
        url: '/api/signup/account',
        body: {
          handle: 'alice.coves.social',
          email: 'alice@example.com',
          password: 'hunter22',
          acceptedTermsVersion: '2026-11-14',
          signupTicket: 'ticket-2',
          emailCode: '654321',
        },
      },
    ])
  })

  it('change email returns to card 2, drops ticket and code, and needs a new code', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'

    h.flow.changeEmail()

    expect(h.flow.card).toBe(2)
    expect(h.flow.emailCode).toBe('')
    await h.flow.submitCode()
    expect(h.net.requests.map((r) => r.url)).toEqual(['/api/signup/email-code'])

    h.flow.email = 'alice@other.example'
    h.net.reply(EMAIL_CODE, codeSent('ticket-2'))
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, loginRedirect())
    await h.flow.requestCode('token-2')
    h.flow.emailCode = '654321'
    await h.flow.submitCode()

    expect(h.net.requests.slice(1, 3)).toEqual([
      {
        method: 'POST',
        url: '/api/signup/email-code',
        body: { email: 'alice@other.example', turnstileToken: 'token-2' },
      },
      {
        method: 'POST',
        url: '/api/signup/account',
        body: {
          handle: 'alice.coves.social',
          email: 'alice@other.example',
          password: 'hunter22',
          acceptedTermsVersion: '2026-11-14',
          signupTicket: 'ticket-2',
          emailCode: '654321',
        },
      },
    ])
  })
})

describe('B7 success', () => {
  it('web: creates the account, signs in and navigates to the returned redirectUrl', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, loginRedirect())

    await h.flow.submitCode()

    expect(h.net.requests.slice(1)).toEqual([
      {
        method: 'POST',
        url: '/api/signup/account',
        body: {
          handle: 'alice.coves.social',
          email: 'alice@example.com',
          password: 'hunter22',
          acceptedTermsVersion: '2026-11-14',
          signupTicket: 'ticket-1',
          emailCode: '123456',
        },
      },
      {
        method: 'POST',
        url: '/api/auth/login',
        body: {
          handle: 'alice.coves.social',
          instance: 'https://coves.example',
          redirect: '/c/news',
        },
      },
    ])
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(
      'https://coves.example/oauth/login?handle=alice.coves.social',
    )
    expect(h.flow.error).toBeNull()
  })

  it('mobile: navigates to the mobile OAuth start without calling /api/auth/login', async () => {
    const h = setup({ mobileRedirectUri: 'social.coves:/callback' })
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, created())

    await h.flow.submitCode()

    expect(h.net.requests.map((r) => r.url)).toEqual([
      '/api/signup/email-code',
      '/api/signup/account',
    ])
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(
      'https://coves.example/oauth/mobile/login?handle=alice.coves.social&redirect_uri=social.coves%3A%2Fcallback',
    )
  })

  it.each([
    [
      '503 handle_resolution_failed',
      () => json(503, { error: 'handle_resolution_failed' }),
    ],
    ['a network failure', () => 'reject' as const],
  ])('web: sign-in after creation fails with %s', async (_name, response) => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, response())

    await h.flow.submitCode()

    expect(h.net.requests.map((r) => r.url)).toEqual([
      '/api/signup/email-code',
      '/api/signup/account',
      '/api/auth/login',
    ])
    expect(h.flow.error).toMatchObject({ card: 3, code: 'setupIncomplete' })
    expect(h.navigate).not.toHaveBeenCalled()
  })
})

describe('F1 dead ticket after a code', () => {
  it('canSubmitCode is true only while a codeSent ticket is held and no request is pending', async () => {
    const h = setup()
    await reachEmailCard(h)
    expect(h.flow.canSubmitCode).toBe(false)

    h.net.reply(EMAIL_CODE, codeSent('ticket-1'))
    await h.flow.requestCode('token-1')
    expect(h.flow.canSubmitCode).toBe(true)

    const pending = deferred()
    h.net.reply(ACCOUNT, pending.promise)
    h.flow.emailCode = '123456'
    const submitting = h.flow.submitCode()
    expect(h.flow.busy).toBe(true)
    expect(h.flow.canSubmitCode).toBe(false)

    pending.answer(json(400, { error: 'InvalidEmailCode' }))
    await submitting
    expect(h.flow.canSubmitCode).toBe(true)
  })

  it('canSubmitCode is false with a skipped ticket', async () => {
    const h = setup()
    await reachEmailCard(h)
    const pending = deferred()
    h.net.reply(EMAIL_CODE, skipped('ticket-1'))
    h.net.reply(ACCOUNT, pending.promise)

    const requesting = h.flow.requestCode('token-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.flow.canSubmitCode).toBe(false)

    pending.answer(json(400, { error: 'HandleNotAvailable' }))
    await requesting
    expect(h.flow.canSubmitCode).toBe(false)
  })

  it.each(['ExpiredSignupTicket', 'InvalidSignupTicket'])(
    '%s drops the ticket, stays on card 3 and sends nothing on a second submit',
    async (error) => {
      const h = setup()
      await reachCodeCard(h)
      h.flow.emailCode = '123456'
      h.net.reply(ACCOUNT, json(400, { error }))

      await h.flow.submitCode()

      expect(h.flow.card).toBe(3)
      expect(h.flow.error).toMatchObject({ card: 3, code: 'expiredCode' })

      await h.flow.submitCode()

      expect(accountRequests(h)).toHaveLength(1)
      expect(h.flow.canSubmitCode).toBe(false)
    },
  )

  it('a resend after a dead ticket makes submitCode work with the new ticket', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(400, { error: 'ExpiredSignupTicket' }), created())
    h.net.reply(EMAIL_CODE, codeSent('ticket-2'))
    h.net.reply(LOGIN, loginRedirect())
    await h.flow.submitCode()

    await h.flow.requestCode('token-2')
    expect(h.flow.canSubmitCode).toBe(true)
    h.flow.emailCode = '654321'
    await h.flow.submitCode()

    expect(accountRequests(h).map((request) => request.body)).toEqual([
      expect.objectContaining({
        signupTicket: 'ticket-1',
        emailCode: '123456',
      }),
      expect.objectContaining({
        signupTicket: 'ticket-2',
        emailCode: '654321',
      }),
    ])
    expect(h.navigate).toHaveBeenCalledOnce()
  })
})

describe('F3 EmailAlreadyRegistered spends the ticket', () => {
  it('after a code, a second submitCode or submitAccount sends no account request', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(409, { error: 'EmailAlreadyRegistered' }))

    await h.flow.submitCode()
    expect(h.flow.error).toMatchObject({ card: 3, code: 'alreadyRegistered' })

    await h.flow.submitCode()
    await h.flow.submitAccount()

    expect(accountRequests(h)).toHaveLength(1)
    expect(h.flow.card).toBe(2)
  })

  it('with verification skipped, a following submitAccount goes to card 2 without a request', async () => {
    const h = setup()
    await reachEmailCard(h)
    h.net.reply(EMAIL_CODE, skipped('ticket-1'))
    h.net.reply(ACCOUNT, json(409, { error: 'EmailAlreadyRegistered' }))
    await h.flow.requestCode('token-1')
    expect(h.flow.error).toMatchObject({ card: 2, code: 'alreadyRegistered' })

    await h.flow.submitAccount()

    expect(accountRequests(h)).toHaveLength(1)
    expect(h.flow.card).toBe(2)
    expect(h.flow.error).toBeNull()
  })
})

describe('F4 InvalidEmail from createAccount', () => {
  it('returns to card 2 and drops the ticket', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(400, { error: 'InvalidEmail' }))

    await h.flow.submitCode()
    expect(h.flow.card).toBe(2)
    expect(h.flow.error).toMatchObject({ card: 2, code: 'invalidEmail' })

    await h.flow.submitCode()
    await h.flow.submitAccount()

    expect(accountRequests(h)).toHaveLength(1)
    expect(h.flow.card).toBe(2)
    expect(h.flow.canSubmitCode).toBe(false)
  })
})

describe('F5 finished', () => {
  /** Calls every submit with valid input; a finished flow must send nothing. */
  async function submitEverything(h: Harness) {
    h.flow.emailCode = '123456'
    await h.flow.submitCode()
    await h.flow.submitAccount()
    await h.flow.requestCode('token-9')
  }

  it('is not finished before the account exists', async () => {
    const h = setup()
    await reachCodeCard(h)

    expect(h.flow.finished).toBe(false)
  })

  it.each([
    ['web', null, [created(), loginRedirect()]],
    ['mobile', 'social.coves:/callback', [created()]],
  ] as const)(
    '%s: is finished after the account is created',
    async (_name, mobileRedirectUri, replies) => {
      const h = setup({ mobileRedirectUri })
      await reachCodeCard(h)
      h.flow.emailCode = '123456'
      h.net.reply(ACCOUNT, replies[0])
      if (replies[1]) h.net.reply(LOGIN, replies[1])

      await h.flow.submitCode()

      expect(h.flow.finished).toBe(true)
      expect(h.flow.canSubmitCode).toBe(false)
    },
  )

  it('500 AccountSetupIncomplete finishes the flow and later submits send nothing', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(500, { error: 'AccountSetupIncomplete' }))

    await h.flow.submitCode()
    expect(h.flow.error).toMatchObject({ card: 3, code: 'setupIncomplete' })
    const sent = h.net.requests.length

    await submitEverything(h)

    expect(h.net.requests).toHaveLength(sent)
    expect(h.flow.finished).toBe(true)
    expect(h.flow.canSubmitCode).toBe(false)
  })

  it('a failed sign-in after creation finishes the flow and a retry sends nothing', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, json(503, { error: 'handle_resolution_failed' }))

    await h.flow.submitCode()
    expect(h.flow.error).toMatchObject({ card: 3, code: 'setupIncomplete' })
    const sent = h.net.requests.length

    await submitEverything(h)

    expect(h.net.requests).toHaveLength(sent)
    expect(h.flow.finished).toBe(true)
  })
})

describe('F6 the ticket is bound to its email', () => {
  it('codeSentTo is null until a code is sent, then the requested email', async () => {
    const h = setup()
    await reachEmailCard(h)
    expect(h.flow.codeSentTo).toBeNull()

    h.net.reply(EMAIL_CODE, codeSent('ticket-1'))
    await h.flow.requestCode('token-1')
    expect(h.flow.codeSentTo).toBe('alice@example.com')

    h.flow.changeEmail()
    expect(h.flow.codeSentTo).toBeNull()
  })

  it('an email edited while the code request is pending does not reach createAccount', async () => {
    const h = setup()
    await reachEmailCard(h)
    const pending = deferred()
    h.net.reply(EMAIL_CODE, pending.promise)
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, loginRedirect())

    const requesting = h.flow.requestCode('token-1')
    h.flow.email = 'mallory@example.com'
    pending.answer(
      json(200, { signupTicket: 'ticket-1', verification: 'codeSent' }),
    )
    await requesting
    h.flow.emailCode = '123456'
    await h.flow.submitCode()

    expect(accountRequests(h).map((request) => request.body)).toEqual([
      expect.objectContaining({ email: 'alice@example.com' }),
    ])
    expect(h.flow.codeSentTo).toBe('alice@example.com')
  })

  it('with verification skipped, an email edited mid-request does not reach createAccount', async () => {
    const h = setup()
    await reachEmailCard(h)
    const pending = deferred()
    h.net.reply(EMAIL_CODE, pending.promise)
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, loginRedirect())

    const requesting = h.flow.requestCode('token-1')
    h.flow.email = 'mallory@example.com'
    pending.answer(
      json(200, { signupTicket: 'ticket-1', verification: 'skipped' }),
    )
    await requesting

    expect(accountRequests(h).map((request) => request.body)).toEqual([
      expect.objectContaining({ email: 'alice@example.com' }),
    ])
  })

  it('an email edited after the code was sent does not reach createAccount', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, loginRedirect())

    h.flow.email = 'mallory@example.com'
    h.flow.emailCode = '123456'
    await h.flow.submitCode()

    expect(accountRequests(h).map((request) => request.body)).toEqual([
      expect.objectContaining({ email: 'alice@example.com' }),
    ])
  })
})

describe('F7 dispose stops pending continuations', () => {
  it('while a skipped email-code request is pending, no account request follows', async () => {
    const h = setup()
    await reachEmailCard(h)
    const pending = deferred()
    h.net.reply(EMAIL_CODE, pending.promise)
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, loginRedirect())

    const requesting = h.flow.requestCode('token-1')
    h.flow.dispose()
    pending.answer(skipped('ticket-1'))
    await requesting

    expect(accountRequests(h)).toEqual([])
    expect(h.navigate).not.toHaveBeenCalled()
  })

  it.each([
    ['web', null],
    ['mobile', 'social.coves:/callback'],
  ] as const)(
    '%s: while the account request is pending, nothing navigates',
    async (_name, mobileRedirectUri) => {
      const h = setup({ mobileRedirectUri })
      await reachCodeCard(h)
      const pending = deferred()
      h.net.reply(ACCOUNT, pending.promise)
      h.net.reply(LOGIN, loginRedirect())
      h.flow.emailCode = '123456'

      const submitting = h.flow.submitCode()
      h.flow.dispose()
      pending.answer(created())
      await submitting

      expect(h.net.requests.map((request) => request.url)).not.toContain(
        '/api/auth/login',
      )
      expect(h.navigate).not.toHaveBeenCalled()
    },
  )
})

describe('F8 HandleNotAvailable from createAccount', () => {
  it('marks the handle taken', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(400, { error: 'HandleNotAvailable' }))

    await h.flow.submitCode()

    expect(h.flow.availability).toEqual({ state: 'taken' })
  })
})

describe('F13 sign-in link after setupIncomplete', () => {
  it('web: signInUrl is null', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(500, { error: 'AccountSetupIncomplete' }))

    await h.flow.submitCode()

    expect(h.flow.signInUrl).toBeNull()
  })

  it('mobile: signInUrl is the mobile OAuth start for the created handle', async () => {
    const h = setup({ mobileRedirectUri: 'social.coves:/callback' })
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(500, { error: 'AccountSetupIncomplete' }))

    await h.flow.submitCode()

    expect(h.flow.error).toMatchObject({ code: 'setupIncomplete' })
    expect(h.flow.signInUrl).toBe(
      'https://coves.example/oauth/mobile/login?handle=alice.coves.social&redirect_uri=social.coves%3A%2Fcallback',
    )
  })
})

describe('F15 InvalidCaptcha on a resend', () => {
  it('keeps card 3 with captcha and the held ticket still works', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.net.reply(EMAIL_CODE, json(403, { error: 'InvalidCaptcha' }))
    h.net.reply(ACCOUNT, created())
    h.net.reply(LOGIN, loginRedirect())

    await h.flow.requestCode('token-2')

    expect(h.flow.card).toBe(3)
    expect(h.flow.error).toMatchObject({ card: 3, code: 'captcha' })

    h.flow.emailCode = '123456'
    await h.flow.submitCode()

    expect(accountRequests(h).map((request) => request.body)).toEqual([
      expect.objectContaining({
        signupTicket: 'ticket-1',
        emailCode: '123456',
      }),
    ])
  })
})

describe('T2 requestCode network failure', () => {
  it('T2 a rejected email-code request keeps card 2 with generic', async () => {
    const h = setup()
    await reachEmailCard(h)
    h.net.reply(EMAIL_CODE, 'reject')

    await h.flow.requestCode('token-1')

    expect(h.flow.card).toBe(2)
    expect(h.flow.error).toEqual({ card: 2, code: 'generic' })
    expect(h.flow.busy).toBe(false)
  })
})

describe('T3 busy and the in-flight guard', () => {
  it.each([
    ['web', null, [created(), loginRedirect()]],
    ['mobile', 'social.coves:/callback', [created()]],
  ] as const)(
    'T3 %s: busy stays true after a successful submit',
    async (_name, mobileRedirectUri, replies) => {
      const h = setup({ mobileRedirectUri })
      await reachCodeCard(h)
      h.flow.emailCode = '123456'
      h.net.reply(ACCOUNT, replies[0])
      if (replies[1]) h.net.reply(LOGIN, replies[1])

      await h.flow.submitCode()

      expect(h.navigate).toHaveBeenCalledOnce()
      expect(h.flow.busy).toBe(true)
    },
  )

  it('T3 busy is false again after a failed submit', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(400, { error: 'InvalidEmailCode' }))

    await h.flow.submitCode()

    expect(h.flow.busy).toBe(false)
  })

  it('T3 a second submitCode while the account reply is held sends one account request', async () => {
    const h = setup()
    await reachCodeCard(h)
    h.flow.emailCode = '123456'
    const pending = deferred()
    h.net.reply(ACCOUNT, pending.promise, created())
    h.net.reply(LOGIN, loginRedirect(), loginRedirect())

    const first = h.flow.submitCode()
    const second = h.flow.submitCode()
    pending.answer(created())
    await Promise.all([first, second])

    expect(accountRequests(h)).toHaveLength(1)
    expect(h.navigate).toHaveBeenCalledOnce()
  })

  it('T3 a second requestCode while the email-code reply is held sends one email-code request', async () => {
    const h = setup()
    await reachEmailCard(h)
    const pending = deferred()
    h.net.reply(EMAIL_CODE, pending.promise, codeSent('ticket-2'))

    const first = h.flow.requestCode('token-1')
    const second = h.flow.requestCode('token-2')
    pending.answer(codeSent('ticket-1'))
    await Promise.all([first, second])

    expect(
      h.net.requests.filter((r) => r.url === '/api/signup/email-code'),
    ).toHaveLength(1)
  })
})

describe('T7 malformed email-code reply', () => {
  it('T7 a codeSent 200 without a ticket keeps card 2 with generic', async () => {
    const h = setup()
    await reachEmailCard(h)
    h.net.reply(EMAIL_CODE, json(200, { verification: 'codeSent' }))

    await h.flow.requestCode('token-1')

    expect(h.flow.card).toBe(2)
    expect(h.flow.error).toEqual({ card: 2, code: 'generic' })
    expect(h.flow.canSubmitCode).toBe(false)
  })
})

describe('T8 unknown availability reason', () => {
  it('T8 maps reason reserved to unknown', async () => {
    const { flow, checkAvailability } = setup()
    checkAvailability.mockResolvedValue({
      available: false,
      reason: 'reserved',
      message: 'Reserved handle',
    })

    flow.setUsername('alice')
    await vi.advanceTimersByTimeAsync(400)

    expect(flow.availability).toEqual({ state: 'unknown' })
  })
})

describe('R1 a finished flow keeps its recovery state', () => {
  it.each([
    [
      '500 AccountSetupIncomplete',
      [json(500, { error: 'AccountSetupIncomplete' })],
    ],
    [
      'a failed sign-in after a 200',
      [created(), json(503, { error: 'handle_resolution_failed' })],
    ],
  ] as const)(
    'R1 after %s, changeEmail does nothing',
    async (_name, replies) => {
      const h = setup()
      await reachCodeCard(h)
      h.flow.emailCode = '123456'
      h.net.reply(ACCOUNT, replies[0])
      if (replies[1]) h.net.reply(LOGIN, replies[1])
      await h.flow.submitCode()
      expect(h.flow.error).toEqual({ card: 3, code: 'setupIncomplete' })

      h.flow.changeEmail()

      expect({
        card: h.flow.card,
        error: h.flow.error,
        codeSentTo: h.flow.codeSentTo,
      }).toEqual({
        card: 3,
        error: { card: 3, code: 'setupIncomplete' },
        codeSentTo: 'alice@example.com',
      })
    },
  )
})

describe('R2 a resend goes to the address the code was sent to', () => {
  const emailCodeBodies = (h: Harness) =>
    h.net.requests
      .filter((request) => request.url === '/api/signup/email-code')
      .map((request) => request.body)

  /** Card 3 for alice, with flow.email edited to bob while the code request was pending. */
  async function reachCodeCardThenEditEmail(h: Harness) {
    await reachEmailCard(h)
    const pending = deferred()
    h.net.reply(EMAIL_CODE, pending.promise)
    const requesting = h.flow.requestCode('token-1')
    h.flow.email = 'bob@example.com'
    pending.answer(codeSent('ticket-1'))
    await requesting
    expect(h.flow.card).toBe(3)
    expect(h.flow.codeSentTo).toBe('alice@example.com')
  }

  it('R2 a resend from card 3 posts the address the code was sent to', async () => {
    const h = setup()
    await reachCodeCardThenEditEmail(h)
    h.net.reply(EMAIL_CODE, codeSent('ticket-2'))

    await h.flow.requestCode('token-2')

    expect(emailCodeBodies(h)[1]).toEqual({
      email: 'alice@example.com',
      turnstileToken: 'token-2',
    })
  })

  it('R2 a resend after a dead ticket on card 3 still posts the address the code was sent to', async () => {
    const h = setup()
    await reachCodeCardThenEditEmail(h)
    h.flow.emailCode = '123456'
    h.net.reply(ACCOUNT, json(400, { error: 'ExpiredSignupTicket' }))
    await h.flow.submitCode()
    expect(h.flow.error).toMatchObject({ card: 3, code: 'expiredCode' })
    h.net.reply(EMAIL_CODE, codeSent('ticket-2'))

    await h.flow.requestCode('token-2')

    expect(emailCodeBodies(h)[1]).toEqual({
      email: 'alice@example.com',
      turnstileToken: 'token-2',
    })
  })

  it('R2 on card 2, the first request and the one after changeEmail use flow.email', async () => {
    const h = setup()
    await reachEmailCard(h)
    h.net.reply(EMAIL_CODE, codeSent('ticket-1'), codeSent('ticket-2'))
    await h.flow.requestCode('token-1')

    h.flow.changeEmail()
    h.flow.email = 'bob@example.com'
    await h.flow.requestCode('token-2')

    expect(emailCodeBodies(h)).toEqual([
      { email: 'alice@example.com', turnstileToken: 'token-1' },
      { email: 'bob@example.com', turnstileToken: 'token-2' },
    ])
  })
})

describe('disallowedHandleCharacters', () => {
  it.each([
    ['alice-2', ''],
    ['Alice', ''],
    [';lkasdjf0', '“;”'],
    ['a.b;c;', '“.”, “;”'],
    ['two words', 'spaces'],
  ])('%s → %s', (username, expected) => {
    expect(disallowedHandleCharacters(username)).toBe(expected)
  })
})

describe('username length', () => {
  it('flags a username over 18 characters without asking the server', () => {
    const checkAvailability = vi.fn()
    const flow = new SignupFlow({
      handleSuffix: '.coves.social',
      checkAvailability,
    } as unknown as SignupDeps)
    flow.setUsername('a'.repeat(19))
    expect(flow.availability).toEqual({ state: 'tooLong' })
    expect(flow.canContinueAccount).toBe(false)
    flow.setUsername('a'.repeat(18))
    expect(flow.availability.state).toBe('checking')
    flow.dispose()
  })
})

describe('reserved names', () => {
  it('an invalid answer that says reserved becomes the reserved state', async () => {
    vi.useFakeTimers()
    const flow = new SignupFlow({
      handleSuffix: '.coves.social',
      checkAvailability: async () => ({
        available: false,
        reason: 'invalid',
        message: 'this name is reserved',
      }),
    } as unknown as SignupDeps)
    flow.setUsername('admin')
    await vi.runAllTimersAsync()
    expect(flow.availability).toEqual({ state: 'reserved' })
    expect(flow.canContinueAccount).toBe(false)
    flow.dispose()
    vi.useRealTimers()
  })
})

describe('looksLikeEmail', () => {
  it.each([
    ['alice@example.com', true],
    [' alice.b+tag@mail.example.co.uk ', true],
    ['testuser.23;@gmail.com', false],
    ['alice@localhost', false],
    ['alice example@example.com', false],
    ['alice@', false],
  ])('%s → %s', (value, expected) => {
    expect(looksLikeEmail(value)).toBe(expected)
  })
})
