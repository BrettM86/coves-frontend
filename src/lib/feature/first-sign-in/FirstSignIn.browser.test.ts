// @vitest-environment jsdom
/**
 * The first-sign-in flow mounted in the root layout: after sign-in, off the
 * sign-in and OAuth pages, it asks the server once per account and opens the
 * dialog only when the server says to show it.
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
    getFirstSignIn: vi.fn(),
    dismissFirstSignIn: vi.fn(),
    requestEmailVerification: vi.fn(),
    confirmEmailVerification: vi.fn(),
    updateProfile: vi.fn(),
  },
  invalidate: vi.fn(async (_dependency: string) => {}),
  logWarn: vi.fn(),
  reactive: {
    read: (_key: 'state' | 'url' | 'viewer'): unknown => undefined,
    write: (_key: 'state' | 'url' | 'viewer', _value: unknown) => {},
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
    get url() {
      return mocks.reactive.read('url') as URL
    },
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

let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let client: typeof import('svelte')
let didCounter = 0
/** A DID unique to the test, so no earlier test's once-per-DID check applies. */
let did: string

beforeEach(async () => {
  client = await import('svelte')
  const { SvelteMap } = await import('svelte/reactivity')
  const values = new SvelteMap<string, unknown>([
    ['state', {}],
    ['url', new URL('http://localhost/')],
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
  didCounter++
  did = `did:plc:firstsignin${didCounter}`
  mocks.api.getFirstSignIn.mockReset().mockResolvedValue({ show: true })
  mocks.api.dismissFirstSignIn.mockReset().mockResolvedValue(undefined)
  mocks.api.requestEmailVerification.mockReset().mockResolvedValue(undefined)
  mocks.api.confirmEmailVerification.mockReset().mockResolvedValue(undefined)
  mocks.api.updateProfile.mockReset().mockResolvedValue({})
  mocks.invalidate.mockReset().mockImplementation(async () => {
    mocks.reactive.write('state', {})
  })
  mocks.logWarn.mockReset()
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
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

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

function signIn(viewerDid: string = did): void {
  mocks.reactive.write('viewer', {
    type: 'authenticated',
    did: viewerDid,
    handle: 'mari.coves.social',
    verifiedMethods: ['email'],
  })
}

function signOut(): void {
  mocks.reactive.write('viewer', { type: 'guest' })
}

function navigate(pathname: string): void {
  mocks.reactive.write('url', new URL(pathname, 'http://localhost'))
}

async function mountFirstSignIn(): Promise<void> {
  const FirstSignIn = (await import('./FirstSignIn.svelte')).default
  mounted = client.mount(FirstSignIn, { target, intro: false })
  await settle()
}

function firstSignInDialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[data-testid="first-sign-in-dialog"]',
  )
}

describe('FirstSignIn', () => {
  it('opens the dialog for a signed-in viewer on / when the server says to show it', async () => {
    signIn()
    await mountFirstSignIn()

    await vi.waitFor(() => expect(firstSignInDialog()).not.toBeNull())
  })

  it('shows nothing and records no dismissal when the server says not to show it', async () => {
    mocks.api.getFirstSignIn.mockResolvedValue({ show: false })
    signIn()
    await mountFirstSignIn()

    await vi.waitFor(() =>
      expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce(),
    )
    await settle()
    expect(firstSignInDialog()).toBeNull()
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('shows nothing and records no dismissal when the account has no record yet', async () => {
    mocks.api.getFirstSignIn.mockRejectedValue(
      new XrpcError(404, 'AccountNotFound', 'no account'),
    )
    signIn()
    await mountFirstSignIn()

    await vi.waitFor(() =>
      expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce(),
    )
    await settle()
    expect(firstSignInDialog()).toBeNull()
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('shows nothing when the check fails', async () => {
    mocks.api.getFirstSignIn.mockRejectedValue(
      new XrpcError(500, 'InternalServerError', 'boom'),
    )
    signIn()
    await mountFirstSignIn()

    await vi.waitFor(() =>
      expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce(),
    )
    await settle()
    expect(firstSignInDialog()).toBeNull()
  })

  it.each(['/login', '/signup', '/oauth/callback'])(
    'does not check on %s',
    async (pathname) => {
      navigate(pathname)
      signIn()
      await mountFirstSignIn()

      expect(mocks.api.getFirstSignIn).not.toHaveBeenCalled()
      expect(firstSignInDialog()).toBeNull()
    },
  )

  it('does not check for a guest', async () => {
    await mountFirstSignIn()

    expect(mocks.api.getFirstSignIn).not.toHaveBeenCalled()
  })

  it('does not ask again for the same account after moving to another page', async () => {
    mocks.api.getFirstSignIn.mockResolvedValue({ show: false })
    signIn()
    await mountFirstSignIn()
    await vi.waitFor(() =>
      expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce(),
    )

    navigate('/c/somecommunity')
    await settle()

    expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce()
  })

  describe('when the viewer or page changes while the check is in flight', () => {
    it('waits off /login and opens when the viewer returns to an allowed page', async () => {
      const check = deferred<{ show: boolean }>()
      mocks.api.getFirstSignIn.mockReturnValueOnce(check.promise)
      signIn()
      await mountFirstSignIn()
      await vi.waitFor(() =>
        expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce(),
      )

      navigate('/login')
      await settle()
      check.resolve({ show: true })
      await settle()
      expect(firstSignInDialog()).toBeNull()

      navigate('/')
      await settle()
      await vi.waitFor(() => expect(firstSignInDialog()).not.toBeNull())
    })

    it.each([
      ['switches to another account', () => signIn(`${did}other`)],
      ['signs out', signOut],
    ])(
      'opens no dialog for the old account when the viewer %s',
      async (_change, change) => {
        const check = deferred<{ show: boolean }>()
        mocks.api.getFirstSignIn
          .mockReturnValueOnce(check.promise)
          .mockResolvedValue({ show: false })
        signIn()
        await mountFirstSignIn()
        await vi.waitFor(() =>
          expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce(),
        )

        change()
        await settle()
        check.resolve({ show: true })
        await settle()

        expect(firstSignInDialog()).toBeNull()
      },
    )
  })
})
