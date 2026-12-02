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
  reactive: {
    read: (_key: 'state' | 'viewer'): unknown => undefined,
    write: (_key: 'state' | 'viewer', _value: unknown) => {},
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
    sessionExpired: false,
    meta: {},
  },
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
  mocks.invalidate.mockClear()
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  await unmountBanner()
  target.remove()
  vi.restoreAllMocks()
})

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
  it('lets an unverified viewer send a code, confirm it and refresh the session', async () => {
    signIn(alice, [])
    await mountBanner()

    expect(byTestId('verify-email-banner')).not.toBeNull()

    await openAndSend()
    await typeCode('123456')
    await click('verify-email-confirm')

    await vi.waitFor(() =>
      expect(mocks.api.confirmEmailVerification).toHaveBeenCalledWith('123456'),
    )
    await vi.waitFor(() => expect(byTestId('verify-email-done')).not.toBeNull())
    expect(mocks.invalidate).toHaveBeenCalledWith('app:session')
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
})
