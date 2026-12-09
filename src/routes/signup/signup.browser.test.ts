// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '$lib/app/state/i18n/en.json'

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
const publicEnv = vi.hoisted((): Record<string, string | undefined> => ({}))
vi.mock('$env/dynamic/public', () => ({ env: publicEnv }))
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
  publicEnv.PUBLIC_INSTANCE_URL = 'http://127.0.0.1:8090'
  publicEnv.PUBLIC_HANDLE_SUFFIX = '.local.coves.dev'
  ;(await import('./turnstile-mock.test.svelte')).resetIssuedTokens()
  navigateDocument = vi.mocked(
    (await import('$lib/feature/signup/navigate')).navigateDocument,
  )
  navigateDocument.mockReset()
  svelte = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
  vi.useFakeTimers({
    toFake: ['Date', 'setInterval', 'clearInterval'],
    shouldAdvanceTime: true,
  })
})
afterEach(async () => {
  vi.useRealTimers()
  if (mounted) await svelte.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
})

/** Moves the clock past the one-minute Resend cooldown. */
function passResendCooldown(): void {
  vi.advanceTimersByTime(61_000)
  svelte.flushSync()
}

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

async function openResendHelp(): Promise<void> {
  const summary = target.querySelector<HTMLElement>(
    'section[data-active="true"] summary',
  )
  if (!summary) throw new Error('Missing resend help disclosure')
  if (!summary.closest('details')?.open) summary.click()
  await vi.waitFor(() =>
    expect(target.querySelector('[data-turnstile-mock]')).not.toBeNull(),
  )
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
  it('names each task, moves focus, and preserves credentials when going back', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    await mountSignup('http://127.0.0.1:8090/signup')
    const heading = () => target.querySelector('h1')
    expect(heading()?.textContent?.trim()).toBe(
      'Choose a username and password',
    )
    await fillAccountCard('alice')
    expect(heading()?.textContent?.trim()).toBe('Add your email')
    expect(document.activeElement).toBe(heading())
    press('email-back')
    await waitForCard('1')
    expect(document.activeElement).toBe(heading())
    expect(field('username').value).toBe('alice')
    expect(field('password').value).toBe('correct horse')
    press('account-continue')
    await waitForCard('2')
    await requestCode()
    expect(heading()?.textContent?.trim()).toBe('Check your inbox')
    expect(document.activeElement).toBe(heading())
    const help = target.querySelector('section[data-active="true"] details')
    expect(help?.querySelector('summary')?.textContent?.trim()).toMatch(
      /didn[’']t get a code\?/i,
    )
    expect(help?.hasAttribute('open')).toBe(false)
    expect(target.querySelector('[data-turnstile-mock]')).toBeNull()
    expect(action('change-email')?.closest('details')).toBeNull()
    press('change-email')
    await waitForCard('2')
    expect(field('email').value).toBe('alice@example.com')
  })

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

    await openResendHelp()
    const widget = target.querySelector('[data-turnstile-mock]')
    expect(widget).not.toBeNull()
    passResendCooldown()
    solveTurnstile()
    expect(action('resend')?.disabled).toBe(false)
    const summary = action('resend-help')
    if (!summary) throw new Error('Missing resend disclosure')
    summary.click()
    await vi.waitFor(() => expect(summary.closest('details')?.open).toBe(false))
    // Wait for the native toggle event before opening the disclosure again.
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    await openResendHelp()
    expect(target.querySelector('[data-turnstile-mock]')).toBe(widget)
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
    passResendCooldown()
    expect(action('resend')?.disabled).toBe(true)
    press('resend')
    expect(
      requests.filter((request) => request.path === '/api/signup/email-code'),
    ).toHaveLength(2)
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

const skipped: Reply = () =>
  json(200, { signupTicket: 'ticket-1', verification: 'skipped' })

/** The button for an action wherever it is, active card or not. */
function anyAction(name: string): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    `[data-action="${name}"]`,
  )
  if (!button) throw new Error(`no [data-action="${name}"]`)
  return button
}

function alertOn(card: string): HTMLElement | null {
  return target.querySelector<HTMLElement>(
    `section[data-card="${card}"] [role="alert"][data-error]`,
  )
}

/** Press a control of the mocked Turnstile widget on the active card. */
function turnstileControl(attribute: string): void {
  const control = target.querySelector<HTMLButtonElement>(
    `section[data-active="true"] [${attribute}]`,
  )
  if (!control) throw new Error(`no [${attribute}] on the active card`)
  control.click()
  svelte.flushSync()
}

async function submitCodeWith(...replies: Reply[]): Promise<void> {
  reply(ACCOUNT, ...replies)
  type('code', '123456')
  press('code-submit')
  await vi.waitFor(() =>
    expect(
      requests.filter((r) => r.path === '/api/signup/account').length,
    ).toBeGreaterThan(0),
  )
}

describe('signup page review fixes', () => {
  it('F1: a dead ticket disables Create with the code typed until a resend', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'), codeSent('ticket-2'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()
    await submitCodeWith(refusal(400, 'ExpiredSignupTicket'))

    await vi.waitFor(() =>
      expect(alertOn('3')?.getAttribute('data-error')).toBe('expiredCode'),
    )
    expect(field('code').value).toBe('123456')
    expect(action('code-submit')?.disabled).toBe(true)
    expect(alertOn('3')?.textContent).toContain('can no longer be used')

    await openResendHelp()
    passResendCooldown()
    solveTurnstile()
    press('resend')
    await vi.waitFor(() =>
      expect(
        requests.filter((r) => r.path === '/api/signup/email-code'),
      ).toHaveLength(2),
    )
    type('code', '654321')
    await vi.waitFor(() => expect(action('code-submit')?.disabled).toBe(false))
  })

  it('F2: a dead skipped ticket returns to card 2 with expiredTicket', async () => {
    reply(EMAIL_CODE, skipped)
    reply(ACCOUNT, refusal(400, 'ExpiredSignupTicket'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    type('email', 'alice@example.com')
    svelte.flushSync()
    solveTurnstile()
    press('email-continue')

    await vi.waitFor(() =>
      expect(alertOn('2')?.getAttribute('data-error')).toBe('expiredTicket'),
    )
    expect(activeCard()).toBe('2')
    expect(alertOn('2')?.textContent).toContain('timed out')
  })

  it('F5: once the account exists every submit button is disabled', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()
    await openResendHelp()
    await submitCodeWith(refusal(500, 'AccountSetupIncomplete'))
    await vi.waitFor(() =>
      expect(alertOn('3')?.getAttribute('data-error')).toBe('setupIncomplete'),
    )

    solveTurnstile()

    expect({
      account: anyAction('account-continue').disabled,
      email: anyAction('email-continue').disabled,
      code: anyAction('code-submit').disabled,
      resend: anyAction('resend').disabled,
    }).toEqual({ account: true, email: true, code: true, resend: true })
  })

  it('F6: card 3 names the email the code was sent to, not a later edit', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()

    const email = target.querySelector<HTMLInputElement>(
      'section[data-card="2"] input[name="email"]',
    )
    if (!email) throw new Error('no email input')
    email.value = 'mallory@example.com'
    email.dispatchEvent(new Event('input', { bubbles: true }))
    svelte.flushSync()

    const card = target.querySelector('section[data-card="3"]')?.textContent
    expect(card).toContain('alice@example.com')
    expect(card).not.toContain('mallory@example.com')
  })

  it('F9: an invalid handle without a server message shows the handleInvalid text', async () => {
    availability.check = async () => ({ available: false, reason: 'invalid' })
    await mountSignup('http://127.0.0.1:8090/signup')

    type('username', 'al')

    await vi.waitFor(() =>
      expect(
        target.querySelector('[data-availability]')?.getAttribute('data-state'),
      ).toBe('invalid'),
    )
    expect(
      target.querySelector('[data-availability]')?.textContent?.trim(),
    ).toBe(en.signup.error.handleInvalid)
  })

  it('F10: with no PUBLIC_HANDLE_SUFFIX in dev the handle uses the local PDS domain', async () => {
    delete publicEnv.PUBLIC_HANDLE_SUFFIX
    await mountSignup('http://127.0.0.1:8090/signup')

    type('username', 'alice')

    expect(
      target.querySelector('[data-handle-preview]')?.textContent?.trim(),
    ).toBe('alice.local.coves.dev')
  })

  it('F11: a Turnstile error on card 2 shows captchaUnavailable', async () => {
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')

    turnstileControl('data-turnstile-mock-error')

    const alert = alertOn('2')
    expect(alert?.getAttribute('data-error')).toBe('captchaUnavailable')
    expect(alert?.textContent).toContain('challenges.cloudflare.com')
  })

  it('F11: a Turnstile error on the resend widget shows captchaUnavailable on card 3', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()
    await openResendHelp()

    turnstileControl('data-turnstile-mock-error')

    const alert = alertOn('3')
    expect(alert?.closest('details')?.open).toBe(true)
    type('code', '123456')
    expect(action('code-submit')?.disabled).toBe(false)
    expect(alert?.getAttribute('data-error')).toBe('captchaUnavailable')
    expect(alert?.textContent).toContain('challenges.cloudflare.com')
  })

  it('shows a failed resend inside help and keeps the current code usable', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'), refusal(429, 'RateLimited'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()
    await openResendHelp()
    passResendCooldown()
    solveTurnstile()
    press('resend')
    await vi.waitFor(() =>
      expect(alertOn('3')?.dataset.error).toBe('rateLimited'),
    )
    expect(alertOn('3')?.closest('details')?.open).toBe(true)
    type('code', '123456')
    expect(action('code-submit')?.disabled).toBe(false)
  })

  it('F13: in mobile mode the setupIncomplete Log in link starts mobile OAuth', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    await mountSignup(
      'http://127.0.0.1:8090/signup?mobile=1&redirect_uri=social.coves%3A%2Fcallback',
    )
    await fillAccountCard('alice')
    await requestCode()
    await submitCodeWith(refusal(500, 'AccountSetupIncomplete'))

    await vi.waitFor(() =>
      expect(alertOn('3')?.getAttribute('data-error')).toBe('setupIncomplete'),
    )
    expect(alertOn('3')?.querySelector('a')?.getAttribute('href')).toBe(
      'http://127.0.0.1:8090/oauth/mobile/login?handle=alice.local.coves.dev&redirect_uri=social.coves%3A%2Fcallback',
    )
  })
  it('F14: changing the card clears a solved Turnstile token', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()

    await openResendHelp()
    passResendCooldown()
    solveTurnstile()
    expect(action('resend')?.disabled).toBe(false)
    press('change-email')
    await waitForCard('2')

    expect(field('email').value).toBe('alice@example.com')
    expect(action('email-continue')?.disabled).toBe(true)

    solveTurnstile()
    expect(action('email-continue')?.disabled).toBe(false)
  })

  it('F16: the footer Log in link reloads the document', async () => {
    await mountSignup('http://127.0.0.1:8090/signup')

    const links = [
      ...target.querySelectorAll<HTMLAnchorElement>('a[href="/login"]'),
    ].filter((link) => link.closest('section[data-card]') === null)

    expect(links).toHaveLength(1)
    expect(links[0].hasAttribute('data-sveltekit-reload')).toBe(true)
  })
})

describe('signup page test-only gaps', () => {
  it.each([
    ['protocol-relative //evil.example', '%2F%2Fevil.example'],
    ['absolute https://evil.example', 'https%3A%2F%2Fevil.example'],
    ['backslash /\\evil.example', '%2F%5Cevil.example'],
  ])('T4 a %s redirect signs in to / instead', async (_name, redirect) => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    reply(ACCOUNT, created)
    reply(LOGIN, loginRedirect)
    await mountSignup(`http://127.0.0.1:8090/signup?redirect=${redirect}`)
    await fillAccountCard('alice')
    await requestCode()
    type('code', '123456')
    press('code-submit')

    await vi.waitFor(() => expect(navigateDocument).toHaveBeenCalled())
    expect(requests.find((r) => r.path === '/api/auth/login')?.body).toEqual({
      handle: 'alice.local.coves.dev',
      instance: 'http://127.0.0.1:8090',
      redirect: '/',
    })
  })

  it('T5 an expired Turnstile solve disables email-continue', async () => {
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    type('email', 'alice@example.com')
    svelte.flushSync()
    solveTurnstile()
    expect(action('email-continue')?.disabled).toBe(false)

    turnstileControl('data-turnstile-mock-expire')

    expect(action('email-continue')?.disabled).toBe(true)
  })
})

describe('signup page second review fixes', () => {
  it.each([
    [
      '500 AccountSetupIncomplete',
      [refusal(500, 'AccountSetupIncomplete')],
      [],
    ],
    [
      'a failed sign-in after a 200',
      [created],
      [refusal(503, 'handle_resolution_failed')],
    ],
  ])(
    'R1 after %s, change-email is disabled and setupIncomplete stays shown',
    async (_name, accountReplies, loginReplies) => {
      reply(EMAIL_CODE, codeSent('ticket-1'))
      reply(LOGIN, ...loginReplies)
      await mountSignup('http://127.0.0.1:8090/signup')
      await fillAccountCard('alice')
      await requestCode()
      await submitCodeWith(...accountReplies)
      await vi.waitFor(() =>
        expect(alertOn('3')?.getAttribute('data-error')).toBe(
          'setupIncomplete',
        ),
      )

      expect(action('change-email')?.disabled).toBe(true)
      action('change-email')?.click()
      svelte.flushSync()

      expect(activeCard()).toBe('3')
      expect(alertOn('3')?.getAttribute('data-error')).toBe('setupIncomplete')
    },
  )
})

describe('Resend cooldown', () => {
  it('keeps Resend off for a minute after a code is sent, with a countdown', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()
    await openResendHelp()
    solveTurnstile()

    expect(action('resend')?.disabled).toBe(true)
    expect(action('resend')?.textContent).toContain('1:00')

    vi.advanceTimersByTime(30_000)
    svelte.flushSync()
    expect(action('resend')?.textContent).toContain('0:30')

    passResendCooldown()
    expect(action('resend')?.disabled).toBe(false)
  })
})

describe('signup page third review fixes', () => {
  it('announces a malformed email and ties the message to the field', async () => {
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    const email = field('email')
    expect(email.getAttribute('aria-invalid')).not.toBe('true')

    type('email', 'testuser.23;@gmail.com')
    email.dispatchEvent(new FocusEvent('blur'))
    svelte.flushSync()

    const message = target.querySelector<HTMLElement>('[data-email-invalid]')
    expect(message?.getAttribute('role')).toBe('alert')
    expect(email.getAttribute('aria-invalid')).toBe('true')
    expect(message?.id).toBeTruthy()
    expect(email.getAttribute('aria-describedby')?.split(' ')).toContain(
      message?.id,
    )
  })

  it('opens the agreement links in a new tab so the form is kept', async () => {
    await mountSignup('http://127.0.0.1:8090/signup')
    const links = [
      ...target.querySelectorAll<HTMLAnchorElement>('[data-agreement] a'),
    ]
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/community-guidelines',
      '/privacy',
    ])
    for (const link of links) {
      expect(link.target).toBe('_blank')
      expect(link.rel.split(' ')).toContain('noopener')
    }
  })
})

describe('password manager hints', () => {
  /** The inputs a password manager reads as the username, per card. */
  function usernameFields(card: string): HTMLInputElement[] {
    return [
      ...target.querySelectorAll<HTMLInputElement>(
        `section[data-card="${card}"] form input[autocomplete="username"]`,
      ),
    ]
  }

  it('card 1 saves the full handle, not the typed part, with the new password', async () => {
    await mountSignup('http://127.0.0.1:8090/signup')
    type('username', ' Alice')

    const [username, ...others] = usernameFields('1')
    expect(others).toEqual([])
    expect(username.value).toBe('alice.local.coves.dev')
    expect(username.getAttribute('aria-hidden')).toBe('true')
    expect(username.tabIndex).toBe(-1)
    expect(field('username').getAttribute('autocomplete')).toBe('off')

    const password = field('password')
    expect(password.form).toBe(username.form)
    expect(password.getAttribute('autocomplete')).toBe('new-password')
    expect(
      username.compareDocumentPosition(password) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('card 3 carries the full handle next to the one-time code', async () => {
    reply(EMAIL_CODE, codeSent('ticket-1'))
    await mountSignup('http://127.0.0.1:8090/signup')
    await fillAccountCard('alice')
    await requestCode()

    const [username, ...others] = usernameFields('3')
    expect(others).toEqual([])
    expect(username.value).toBe('alice.local.coves.dev')
    expect(username.getAttribute('aria-hidden')).toBe('true')
    expect(username.tabIndex).toBe(-1)
    expect(field('code').form).toBe(username.form)
    expect(
      username.compareDocumentPosition(field('code')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(field('code').getAttribute('autocomplete')).toBe('one-time-code')
  })

  it('offers no username until one is typed', async () => {
    await mountSignup('http://127.0.0.1:8090/signup')
    expect(usernameFields('1')[0].value).toBe('')
    type('username', 'alice')
    type('username', '  ')
    expect(usernameFields('1')[0].value).toBe('')
  })

  it('the email card offers email, not a username', async () => {
    await mountSignup('http://127.0.0.1:8090/signup')
    expect(usernameFields('2')).toEqual([])
    expect(
      target
        .querySelector('section[data-card="2"] input[name="email"]')
        ?.getAttribute('autocomplete'),
    ).toBe('email')
  })
})
