// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pageState = vi.hoisted(() => ({
  url: new URL('http://127.0.0.1:8090/signup'),
}))
const availability = vi.hoisted(() => ({
  check: undefined as
    | undefined
    | ((params: { handle: string }) => Promise<{
        available: boolean
        reason?: string
        message?: string
      }>),
}))

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({
  env: {
    PUBLIC_INSTANCE_URL: 'http://127.0.0.1:8090',
    PUBLIC_HANDLE_SUFFIX: '.local.coves.dev',
  },
}))
vi.mock('$app/state', () => ({
  page: {
    get url() {
      return pageState.url
    },
    route: { id: '/signup' },
    params: {},
    data: {},
    state: {},
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  replaceState: vi.fn(),
}))
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */
    require_.resolve('svelte/package.json').replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({
    checkHandleAvailability: (params: { handle: string }) => {
      if (!availability.check) throw new Error('availability check not set')
      return availability.check(params)
    },
  }),
}))
vi.mock('$lib/feature/signup/navigate', () => ({
  navigateDocument: vi.fn(),
}))
vi.mock(
  '$lib/feature/signup/Turnstile.svelte',
  async () => await import('./turnstile-mock.test.svelte'),
)

interface RecordedRequest {
  method: string
  path: string
  body: unknown
}

type Reply = () => Response

const EMAIL_CODE = 'POST /api/signup/email-code'
const ACCOUNT = 'POST /api/signup/account'
const LOGIN = 'POST /api/auth/login'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const codeSent =
  (ticket: string): Reply =>
  () =>
    json(200, { signupTicket: ticket, verification: 'codeSent' })
const created: Reply = () =>
  json(200, { did: 'did:plc:alice', handle: 'alice.local.coves.dev' })
const loginRedirect: Reply = () =>
  json(200, {
    redirectUrl:
      'http://127.0.0.1:8090/oauth/login?handle=alice.local.coves.dev',
  })
const refusal =
  (status: number, error: string): Reply =>
  () =>
    json(status, { error, message: error })

let requests: RecordedRequest[]
let queues: Map<string, Reply[]>

/** Queue replies for one "METHOD /path" route, answered in order. */
function reply(route: string, ...replies: Reply[]): void {
  queues.set(route, [...(queues.get(route) ?? []), ...replies])
}

let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let svelte: typeof import('svelte')
let navigateDocument: ReturnType<typeof vi.fn>

beforeEach(async () => {
  vi.stubGlobal('__VERSION__', 'test')
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  requests = []
  queues = new Map()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        'http://127.0.0.1:8090',
      )
      const method = init?.method ?? 'GET'
      const raw = init?.body
      requests.push({
        method,
        path: url.pathname,
        body: typeof raw === 'string' ? JSON.parse(raw) : raw,
      })
      const next = queues.get(`${method} ${url.pathname}`)?.shift()
      if (!next) throw new Error(`unexpected request ${method} ${url.pathname}`)
      return next()
    }),
  )
  availability.check = async () => ({ available: true })
  pageState.url = new URL('http://127.0.0.1:8090/signup')
  ;(await import('./turnstile-mock.test.svelte')).resetIssuedTokens()
  navigateDocument = vi.mocked(
    (await import('$lib/feature/signup/navigate')).navigateDocument,
  )
  navigateDocument.mockReset()
  svelte = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await svelte.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
})

async function mountSignup(url: string) {
  pageState.url = new URL(url)
  const Page = (await import('./+page.svelte')).default
  mounted = svelte.mount(Page, {
    target,
    intro: false,
    props: { data: {} } as never,
  })
  svelte.flushSync()
}

function activeCard(): string | null {
  return (
    target
      .querySelector('section[data-card][data-active="true"]')
      ?.getAttribute('data-card') ?? null
  )
}

function field<T extends HTMLInputElement>(name: string): T {
  const input = target.querySelector<T>(
    `section[data-active="true"] input[name="${name}"]`,
  )
  if (!input) throw new Error(`no input[name="${name}"] on the active card`)
  return input
}

function type(name: string, value: string): void {
  const input = field(name)
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  svelte.flushSync()
}

function action(name: string): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(
    `section[data-active="true"] [data-action="${name}"]`,
  )
}

function press(name: string): void {
  const button = action(name)
  if (!button) throw new Error(`no [data-action="${name}"] on the active card`)
  button.click()
  svelte.flushSync()
}

/** Click the mocked Turnstile widget on the active card, issuing token-N. */
function solveTurnstile(): void {
  const widget =
    target.querySelector<HTMLButtonElement>(
      'section[data-active="true"] [data-turnstile-mock]',
    ) ?? target.querySelector<HTMLButtonElement>('[data-turnstile-mock]')
  if (!widget) throw new Error('no Turnstile widget rendered')
  widget.click()
  svelte.flushSync()
}

async function waitForCard(card: string): Promise<void> {
  await vi.waitFor(() => expect(activeCard()).toBe(card))
}

async function fillAccountCard(username: string): Promise<void> {
  type('username', username)
  type('password', 'correct horse')
  press('account-continue')
  await waitForCard('2')
}

async function requestCode(): Promise<void> {
  type('email', 'alice@example.com')
  field('terms').click()
  svelte.flushSync()
  solveTurnstile()
  press('email-continue')
  await waitForCard('3')
}

const accountBody = (handle: string) => ({
  handle,
  email: 'alice@example.com',
  password: 'correct horse',
  acceptedTermsVersion: '2026-11-14',
  signupTicket: 'ticket-1',
  emailCode: '123456',
})

describe('signup page', () => {
  it('creates the account through all three cards and signs in to ?redirect=', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    reply(ACCOUNT, created)
    reply(LOGIN, loginRedirect)
    await mountSignup('http://127.0.0.1:8090/signup?redirect=%2Fc%2Fnews')

    expect(activeCard()).toBe('1')
    await fillAccountCard('alice')
    await requestCode()
    type('code', '123456')
    press('code-submit')

    await vi.waitFor(() =>
      expect(navigateDocument).toHaveBeenCalledWith(
        'http://127.0.0.1:8090/oauth/login?handle=alice.local.coves.dev',
      ),
    )
    expect(requests).toEqual([
      {
        method: 'POST',
        path: '/api/signup/email-code',
        body: { email: 'alice@example.com', turnstileToken: 'token-1' },
      },
      {
        method: 'POST',
        path: '/api/signup/account',
        body: accountBody('alice.local.coves.dev'),
      },
      {
        method: 'POST',
        path: '/api/auth/login',
        body: {
          handle: 'alice.local.coves.dev',
          instance: 'http://127.0.0.1:8090',
          redirect: '/c/news',
        },
      },
    ])
  })

  it('hands a mobile signup to the mobile login continuation, not /api/auth/login', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    reply(ACCOUNT, created)
    await mountSignup(
      'http://127.0.0.1:8090/signup?mobile=1&redirect_uri=social.coves%3A%2Fcallback',
    )

    await fillAccountCard('alice')
    await requestCode()
    type('code', '123456')
    press('code-submit')

    await vi.waitFor(() =>
      expect(navigateDocument).toHaveBeenCalledWith(
        'http://127.0.0.1:8090/oauth/mobile/login?handle=alice.local.coves.dev&redirect_uri=social.coves%3A%2Fcallback',
      ),
    )
    expect(requests.map((request) => request.path)).not.toContain(
      '/api/auth/login',
    )
  })

  it('resends the code only with a fresh Turnstile token', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'), codeSent('ticket-2'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()

    const consumed = action('resend')
    expect(consumed === null || consumed.disabled).toBe(true)

    solveTurnstile()
    expect(action('resend')?.disabled).toBe(false)
    press('resend')

    await vi.waitFor(() =>
      expect(requests).toEqual([
        {
          method: 'POST',
          path: '/api/signup/email-code',
          body: { email: 'alice@example.com', turnstileToken: 'token-1' },
        },
        {
          method: 'POST',
          path: '/api/signup/email-code',
          body: { email: 'alice@example.com', turnstileToken: 'token-2' },
        },
      ]),
    )
    expect(activeCard()).toBe('3')
  })

  it.each([
    { error: 'EmailAlreadyRegistered', status: 400, code: 'alreadyRegistered' },
    { error: 'AccountSetupIncomplete', status: 500, code: 'setupIncomplete' },
  ])(
    '$error shows $code with a link to /login',
    async ({ error, status, code }) => {
      reply(EMAIL_CODE, codeSent('ticket-1'))
      reply(ACCOUNT, refusal(status, error))
      await mountSignup('http://127.0.0.1:8090/signup')
      await fillAccountCard('alice')
      await requestCode()
      type('code', '123456')
      press('code-submit')

      await vi.waitFor(() =>
        expect(
          target
            .querySelector('[role="alert"][data-error]')
            ?.getAttribute('data-error'),
        ).toBe(code),
      )
      expect(
        target.querySelector('[role="alert"][data-error] a[href="/login"]'),
      ).not.toBeNull()
      expect(navigateDocument).not.toHaveBeenCalled()
    },
  )

  it('returns a taken handle to card 1 and retries with the new handle, no new code', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    reply(ACCOUNT, refusal(400, 'HandleNotAvailable'), created)
    reply(LOGIN, loginRedirect)
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()
    type('code', '123456')
    press('code-submit')

    await waitForCard('1')
    expect(
      target
        .querySelector('[role="alert"][data-error]')
        ?.getAttribute('data-error'),
    ).toBe('handleTaken')

    type('username', 'bob')
    press('account-continue')

    await vi.waitFor(() =>
      expect(requests.filter((r) => r.path === '/api/signup/account')).toEqual([
        {
          method: 'POST',
          path: '/api/signup/account',
          body: accountBody('alice.local.coves.dev'),
        },
        {
          method: 'POST',
          path: '/api/signup/account',
          body: accountBody('bob.local.coves.dev'),
        },
      ]),
    )
    expect(
      requests.filter((r) => r.path === '/api/signup/email-code'),
    ).toHaveLength(1)
  })

  it('shows the full handle and the checked availability while typing', async () => {
    const checked: string[] = []
    availability.check = async ({ handle }) => {
      checked.push(handle)
      return { available: false, reason: 'taken' }
    }
    await mountSignup('http://127.0.0.1:8090/signup')

    type('username', 'alice')

    expect(
      target.querySelector('[data-handle-preview]')?.textContent,
    ).toContain('alice.local.coves.dev')
    await vi.waitFor(() =>
      expect(
        target.querySelector('[data-availability]')?.getAttribute('data-state'),
      ).toBe('taken'),
    )
    expect(checked).toEqual(['alice.local.coves.dev'])
  })
})
