// @vitest-environment jsdom
/**
 * The verify-email banner a signed-in, unverified viewer sees, and the dialog
 * it opens to send a code, enter it and confirm. Dismissal lasts for the
 * browser session and is kept per DID.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { XrpcError } from '$lib/api/coves/xrpc'

type PageState = { openModals?: string[] }
type Viewer =
  | { type: 'guest' }
  | {
      type: 'authenticated'
      did: string
      handle: string
      verifiedMethods?: string[]
    }

const mocks = vi.hoisted(() => ({
  api: {
    requestEmailVerification: vi.fn(),
    confirmEmailVerification: vi.fn(),
  },
  invalidate: vi.fn(async (_dependency: string) => {}),
  logWarn: vi.fn(),
  reactive: {
    read: (_key: 'state' | 'viewer' | 'sessionExpired'): unknown => undefined,
    write: (_key: 'state' | 'viewer' | 'sessionExpired', _value: unknown) => {},
  },
}))

function readState(): PageState {
  return (mocks.reactive.read('state') as PageState | undefined) ?? {}
}
function readViewer(): Viewer {
  return (
    (mocks.reactive.read('viewer') as Viewer | undefined) ?? { type: 'guest' }
  )
}

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    get state() {
      return readState()
    },
    url: new URL('http://localhost/'),
  },
}))
vi.mock('$app/navigation', () => ({
  invalidate: mocks.invalidate,
  invalidateAll: vi.fn(async () => {}),
  goto: vi.fn(async () => {}),
  pushState: (_url: string, state: PageState) =>
    mocks.reactive.write('state', state),
  replaceState: (_url: string, state: PageState) =>
    mocks.reactive.write('state', state),
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    get current() {
      return readViewer()
    },
    get isAuthenticated() {
      return readViewer().type === 'authenticated'
    },
    get sessionExpired() {
      return mocks.reactive.read('sessionExpired') === true
    },
    meta: {},
  },
}))
vi.mock('$lib/app/util/log', () => ({
  log: { warn: mocks.logWarn, error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => mocks.api,
  getClient: vi.fn(),
  site: { data: undefined },
}))

const translate = (key: string) => key
vi.mock('$lib/app/state/i18n', () => ({
  t: {
    get: translate,
    subscribe: (run: (translator: typeof translate) => void) => {
      run(translate)
      return () => {}
    },
  },
  locale: {
    set: () => {},
    subscribe: (run: (locale: string) => void) => {
      run('en')
      return () => {}
    },
  },
}))

const svelteClientEntry = async (subpath: string): Promise<unknown> => {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */ require_
      .resolve('svelte/package.json')
      .replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))
vi.mock('svelte-floating-ui', () => ({
  createFloatingActions: () => [
    () => ({ destroy: () => {} }),
    () => ({ update: () => {}, destroy: () => {} }),
  ],
}))
vi.mock('trap-focus-svelte', () => ({
  trapFocus: () => ({ destroy: () => {} }),
}))

const alice = 'did:plc:verifyalice'
const bob = 'did:plc:verifybob'

let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let client: typeof import('svelte')

beforeEach(async () => {
  client = await import('svelte')
  const { SvelteMap } = await import('svelte/reactivity')
  const values = new SvelteMap<string, unknown>([
    ['state', {}],
    ['viewer', { type: 'guest' }],
    ['sessionExpired', false],
  ])
  mocks.reactive.read = (key) => values.get(key)
  mocks.reactive.write = (key, value) => {
    values.set(key, value)
  }
  vi.spyOn(window.history, 'back').mockImplementation(() =>
    mocks.reactive.write('state', {}),
  )
  sessionStorage.clear()
  localStorage.clear()
  mocks.api.requestEmailVerification.mockReset().mockResolvedValue(undefined)
  mocks.api.confirmEmailVerification.mockReset().mockResolvedValue(undefined)
  mocks.invalidate.mockReset().mockImplementation(sveltekitInvalidate)
  mocks.logWarn.mockReset()
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  await unmountBanner()
  target.remove()
  vi.restoreAllMocks()
})

/**
 * SvelteKit's invalidate() reruns load functions and resets page.state to {}
 * (client.js `_invalidate(true, true)`), which the kit Modal reads as a Back
 * press. The mock does the same so a refresh while the dialog is open closes
 * it here too.
 */
async function sveltekitInvalidate(_dependency: string): Promise<void> {
  mocks.reactive.write('state', {})
}

/** A refresh whose reloaded session reports the email verified. */
function refreshMarksVerified(did: string): void {
  mocks.invalidate.mockImplementation(async (dependency: string) => {
    await sveltekitInvalidate(dependency)
    if (dependency === 'app:session') signIn(did, ['email'])
  })
}

async function settle() {
  for (let round = 0; round < 5; round++) {
    await client.tick()
    await Promise.resolve()
    client.flushSync()
  }
}

function signIn(did: string, verifiedMethods: string[]): void {
  mocks.reactive.write('viewer', {
    type: 'authenticated',
    did,
    handle: 'viewer.coves.social',
    verifiedMethods,
  })
}

async function mountBanner(): Promise<void> {
  const Banner = (await import('./VerifyEmailBanner.svelte')).default
  mounted = client.mount(Banner, { target, intro: false })
  await settle()
}

async function unmountBanner(): Promise<void> {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  client.flushSync()
}

function dialogShown(): boolean {
  return document.querySelector('[role="dialog"]') !== null
}

function byTestId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.querySelector<T>(`[data-testid="${id}"]`)
}

function required<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = byTestId<T>(id)
  if (!element) throw new Error(`Missing [data-testid="${id}"]`)
  return element
}

async function click(id: string): Promise<void> {
  required(id).click()
  await settle()
}

async function typeCode(code: string): Promise<void> {
  const input = required<HTMLInputElement>('verify-email-code')
  input.value = code
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}

/** The done step's own close button (its label is the i18n key here). */
function doneCloseButton(): HTMLButtonElement {
  const button = [...document.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === 'emailVerification.close',
  )
  if (!button) throw new Error('Missing the done step close button')
  return button
}

/** The kit Modal's corner close button. */
function modalCloseButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(
    '[role="dialog"] button[aria-label="Close"]',
  )
  if (!button) throw new Error('Missing the modal close button')
  return button
}

async function press(button: HTMLButtonElement): Promise<void> {
  button.click()
  await settle()
}

/** Sends a code, enters it and confirms, ending on the done step. */
async function verify(): Promise<void> {
  await openAndSend()
  await typeCode('123456')
  await click('verify-email-confirm')
  await vi.waitFor(() =>
    expect(mocks.api.confirmEmailVerification).toHaveBeenCalledWith('123456'),
  )
  await settle()
}

/** Opens the dialog from the banner and sends the first code. */
async function openAndSend(): Promise<void> {
  await click('verify-email-open')
  await click('verify-email-send')
  await vi.waitFor(() =>
    expect(mocks.api.requestEmailVerification).toHaveBeenCalled(),
  )
  await settle()
}

describe('VerifyEmailBanner', () => {
  it('lets an unverified viewer send a code, confirm it and see the done step', async () => {
    signIn(alice, [])
    await mountBanner()

    expect(byTestId('verify-email-banner')).not.toBeNull()

    await verify()

    expect(byTestId('verify-email-done')).not.toBeNull()
    expect(dialogShown()).toBe(true)
  })

  it('shows no banner to a viewer whose email is verified', async () => {
    signIn(alice, ['email'])
    await mountBanner()

    expect(byTestId('verify-email-banner')).toBeNull()
  })

  it('shows an error and a resend control when the code has expired, and resend sends a new code', async () => {
    mocks.api.confirmEmailVerification.mockRejectedValue(
      new XrpcError(400, 'ExpiredEmailCode', 'code expired'),
    )
    signIn(alice, [])
    await mountBanner()

    expect(byTestId('verify-email-banner')).not.toBeNull()
    await openAndSend()
    await typeCode('123456')
    await click('verify-email-confirm')

    await vi.waitFor(() =>
      expect(byTestId('verify-email-error')).not.toBeNull(),
    )
    expect(byTestId('verify-email-resend')).not.toBeNull()
    expect(byTestId('verify-email-done')).toBeNull()

    await click('verify-email-resend')

    await vi.waitFor(() =>
      expect(mocks.api.requestEmailVerification).toHaveBeenCalledTimes(2),
    )
  })

  describe('dismissal', () => {
    it('stays hidden after dismiss and after a remount in the same session', async () => {
      signIn(alice, [])
      await mountBanner()
      expect(byTestId('verify-email-banner')).not.toBeNull()

      await click('verify-email-dismiss')
      expect(byTestId('verify-email-banner')).toBeNull()

      await unmountBanner()
      await mountBanner()
      expect(byTestId('verify-email-banner')).toBeNull()
    })

    it('returns for the same DID in a fresh browser session', async () => {
      signIn(alice, [])
      await mountBanner()
      expect(byTestId('verify-email-banner')).not.toBeNull()
      await click('verify-email-dismiss')
      await unmountBanner()

      sessionStorage.clear()
      await mountBanner()

      expect(byTestId('verify-email-banner')).not.toBeNull()
    })

    it('still shows for a different DID after the first one dismissed', async () => {
      signIn(alice, [])
      await mountBanner()
      expect(byTestId('verify-email-banner')).not.toBeNull()
      await click('verify-email-dismiss')
      expect(byTestId('verify-email-banner')).toBeNull()

      signIn(bob, [])
      await settle()

      expect(byTestId('verify-email-banner')).not.toBeNull()
    })
  })

  describe('expired sign-in inside the dialog', () => {
    async function expectSignInLink(): Promise<void> {
      await vi.waitFor(() =>
        expect(byTestId('verify-email-error')).not.toBeNull(),
      )
      expect(
        required('verify-email-error').querySelector('a[href="/login"]'),
      ).not.toBeNull()
    }

    it('shows a sign-in link when confirming fails with AuthExpired', async () => {
      mocks.api.confirmEmailVerification.mockRejectedValue(
        new XrpcError(401, 'AuthExpired', 'session expired'),
      )
      signIn(alice, [])
      await mountBanner()
      await openAndSend()
      await typeCode('123456')
      await click('verify-email-confirm')

      await expectSignInLink()
    })

    it('still shows the sign-in link when the session is marked expired, since the modal covers the recovery banner', async () => {
      mocks.api.confirmEmailVerification.mockImplementation(async () => {
        mocks.reactive.write('sessionExpired', true)
        throw new XrpcError(401, 'AuthExpired', 'session expired')
      })
      signIn(alice, [])
      await mountBanner()
      await openAndSend()
      await typeCode('123456')
      await click('verify-email-confirm')

      await expectSignInLink()
    })

    it('shows the sign-in link when sending a code fails with AuthExpired on an expired session', async () => {
      mocks.api.requestEmailVerification.mockImplementation(async () => {
        mocks.reactive.write('sessionExpired', true)
        throw new XrpcError(401, 'AuthExpired', 'session expired')
      })
      signIn(alice, [])
      await mountBanner()
      await click('verify-email-open')
      await click('verify-email-send')

      await expectSignInLink()
    })
  })

  describe('account switch while the dialog is open', () => {
    it.each([
      { label: 'unverified', verifiedMethods: [] as string[] },
      { label: 'verified', verifiedMethods: ['email'] },
    ])(
      'does not open the dialog for the next account ($label)',
      async ({ verifiedMethods }) => {
        signIn(alice, [])
        await mountBanner()
        await openAndSend()
        expect(byTestId('verify-email-code')).not.toBeNull()

        signIn(bob, verifiedMethods)
        await settle()

        expect(byTestId('verify-email-send')).toBeNull()
        expect(byTestId('verify-email-code')).toBeNull()
        expect(dialogShown()).toBe(false)
      },
    )

    it.each([
      { label: 'unverified', verifiedMethods: [] as string[] },
      { label: 'verified', verifiedMethods: ['email'] },
    ])(
      'does not reopen the dialog for the next account when no code was sent ($label)',
      async ({ verifiedMethods }) => {
        signIn(alice, [])
        await mountBanner()
        await click('verify-email-open')
        expect(byTestId('verify-email-send')).not.toBeNull()

        signIn(bob, verifiedMethods)
        await settle()

        expect(byTestId('verify-email-send')).toBeNull()
        expect(byTestId('verify-email-code')).toBeNull()
        expect(dialogShown()).toBe(false)
      },
    )
  })

  describe('session refresh after verifying', () => {
    it('does not refresh the session while the done step is on screen', async () => {
      refreshMarksVerified(alice)
      signIn(alice, [])
      await mountBanner()

      await verify()

      expect(mocks.invalidate).not.toHaveBeenCalled()
      expect(dialogShown()).toBe(true)
      expect(byTestId('verify-email-done')).not.toBeNull()
    })

    // The dialog is mounted outside the banner's {#if visible}, so the done
    // step survives until the user closes it; the refresh then hides the
    // banner.
    it('refreshes the session once when the done step is closed, then hides the banner', async () => {
      refreshMarksVerified(alice)
      signIn(alice, [])
      await mountBanner()
      await verify()
      expect(byTestId('verify-email-done')).not.toBeNull()

      await press(doneCloseButton())

      await vi.waitFor(() =>
        expect(mocks.invalidate).toHaveBeenCalledWith('app:session'),
      )
      await settle()
      expect(mocks.invalidate).toHaveBeenCalledTimes(1)
      expect(dialogShown()).toBe(false)
      expect(byTestId('verify-email-banner')).toBeNull()
    })

    it('refreshes the session once when the verified dialog is closed from the modal close button', async () => {
      refreshMarksVerified(alice)
      signIn(alice, [])
      await mountBanner()
      await verify()
      expect(byTestId('verify-email-done')).not.toBeNull()

      await press(modalCloseButton())

      await vi.waitFor(() =>
        expect(mocks.invalidate).toHaveBeenCalledWith('app:session'),
      )
      await settle()
      expect(mocks.invalidate).toHaveBeenCalledTimes(1)
      expect(dialogShown()).toBe(false)
      expect(byTestId('verify-email-banner')).toBeNull()
    })

    // Closing while the confirm request is in flight: the dialog is already
    // closed when the success lands, so the refresh must still run then.
    it('refreshes the session once when the confirm succeeds after the dialog was closed mid-request, then hides the banner', async () => {
      refreshMarksVerified(alice)
      let resolveConfirm: () => void = () => {}
      mocks.api.confirmEmailVerification.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resolveConfirm = resolve
        }),
      )
      signIn(alice, [])
      await mountBanner()
      await openAndSend()
      await typeCode('123456')
      await click('verify-email-confirm')
      await vi.waitFor(() =>
        expect(mocks.api.confirmEmailVerification).toHaveBeenCalledWith(
          '123456',
        ),
      )

      await press(modalCloseButton())
      expect(dialogShown()).toBe(false)
      expect(mocks.invalidate).not.toHaveBeenCalled()

      resolveConfirm()
      await settle()

      await vi.waitFor(() =>
        expect(mocks.invalidate).toHaveBeenCalledWith('app:session'),
      )
      await settle()
      expect(mocks.invalidate).toHaveBeenCalledTimes(1)
      expect(dialogShown()).toBe(false)
      expect(byTestId('verify-email-banner')).toBeNull()
    })

    it('logs a warning when the refresh after closing fails, without an unhandled rejection', async () => {
      const unhandled: unknown[] = []
      const onUnhandled = (reason: unknown) => unhandled.push(reason)
      process.on('unhandledRejection', onUnhandled)
      try {
        const failure = new Error('session reload failed')
        mocks.invalidate.mockImplementation(async (dependency: string) => {
          await sveltekitInvalidate(dependency)
          throw failure
        })
        signIn(alice, [])
        await mountBanner()
        await verify()
        expect(byTestId('verify-email-done')).not.toBeNull()

        await press(doneCloseButton())

        await vi.waitFor(() => expect(mocks.logWarn).toHaveBeenCalled())
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(mocks.invalidate).toHaveBeenCalledTimes(1)
        expect(unhandled).toEqual([])
      } finally {
        process.off('unhandledRejection', onUnhandled)
      }
    })

    it.each([
      { label: 'before sending a code', sendCode: false },
      { label: 'after sending a code', sendCode: true },
    ])(
      'does not refresh the session when the dialog is closed without verifying ($label)',
      async ({ sendCode }) => {
        signIn(alice, [])
        await mountBanner()
        if (sendCode) await openAndSend()
        else await click('verify-email-open')
        expect(dialogShown()).toBe(true)

        await press(modalCloseButton())
        await new Promise((resolve) => setTimeout(resolve, 0))
        await settle()

        expect(dialogShown()).toBe(false)
        expect(mocks.invalidate).not.toHaveBeenCalled()
        expect(byTestId('verify-email-banner')).not.toBeNull()
      },
    )
  })
})
