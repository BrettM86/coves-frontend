// @vitest-environment jsdom
/**
 * Both automatic flows mounted together, as in the root layout: the Bluesky
 * import offer waits until the first-sign-in flow has finished or is not
 * shown, including the session refresh that follows a verified email.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { XrpcError } from '$lib/api/coves/xrpc'
import type { BlueskyProfileImportField } from '$lib/api/coves/types'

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
    getBlueskyProfileImport: vi.fn(),
    importBlueskyProfile: vi.fn(),
  },
  importDismiss: vi.fn(async () => {}),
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
vi.mock('$lib/feature/bluesky-import/dismiss', () => ({
  dismissBlueskyProfileImport: mocks.importDismiss,
}))
vi.mock('$lib/feature/feeds/feed.svelte', () => ({
  feeds: { clear: vi.fn() },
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

const fields: BlueskyProfileImportField[] = [
  { field: 'displayName', bluesky: 'Alice', covesIsEmpty: false },
  { field: 'description', bluesky: 'Kites and tides', covesIsEmpty: true },
]

let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let client: typeof import('svelte')
let didCounter = 0
/**
 * A DID unique to the test: the import offer claims its check once per DID in
 * sessionStorage and in module memory, so each test starts unclaimed.
 */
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
  did = `did:plc:importorder${didCounter}`
  mocks.api.getFirstSignIn.mockReset().mockResolvedValue({ show: true })
  mocks.api.dismissFirstSignIn.mockReset().mockResolvedValue(undefined)
  mocks.api.requestEmailVerification.mockReset().mockResolvedValue(undefined)
  mocks.api.confirmEmailVerification.mockReset().mockResolvedValue(undefined)
  mocks.api.updateProfile.mockReset().mockResolvedValue({})
  mocks.api.getBlueskyProfileImport
    .mockReset()
    .mockResolvedValue({ status: 'offer', fields })
  mocks.api.importBlueskyProfile.mockReset()
  mocks.importDismiss.mockClear()
  mocks.invalidate.mockReset().mockImplementation(sveltekitInvalidate)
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

/**
 * SvelteKit's invalidate() resets page.state to {}, which the kit Modal reads
 * as a Back press; the mock does the same so an import dialog opened before
 * the refresh lands would be closed by it.
 */
async function sveltekitInvalidate(_dependency: string): Promise<void> {
  mocks.reactive.write('state', {})
}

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

function signIn(verifiedMethods: string[] = ['email']): void {
  mocks.reactive.write('viewer', {
    type: 'authenticated',
    did,
    handle: 'alice.coves.social',
    verifiedMethods,
  })
}

function navigate(pathname: string): void {
  mocks.reactive.write('url', new URL(pathname, 'http://localhost'))
}

async function mountBoth(): Promise<void> {
  const Harness = (await import('./FirstSignInWithImport.test.svelte')).default
  mounted = client.mount(Harness, { target, intro: false })
  await settle()
}

/** Both flows with the import offer mounted before the first-sign-in flow. */
async function mountImportFirst(): Promise<void> {
  const Harness = (await import('./ImportBeforeFirstSignIn.test.svelte'))
    .default
  mounted = client.mount(Harness, { target, intro: false })
  await settle()
}

function byTestId(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function required<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.querySelector<T>(`[data-testid="${id}"]`)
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

/** The import offer's dialog, recognised by its field checkboxes. */
function importDialog(): HTMLElement | null {
  return (
    document
      .querySelector(
        '[role="dialog"] input[type="checkbox"][value="description"]',
      )
      ?.closest<HTMLElement>('[role="dialog"]') ?? null
  )
}

/** Waits for the first-sign-in dialog and skips its profile step. */
async function skipFirstSignIn(): Promise<void> {
  await vi.waitFor(() =>
    expect(byTestId('first-sign-in-profile')).not.toBeNull(),
  )
  // The card flow ends on a review step, where Skip ends it unsaved.
  for (let presses = 0; presses < 5; presses++) {
    if (byTestId('first-sign-in-profile')?.dataset.step === 'review') break
    await click('first-sign-in-next')
  }
  await click('first-sign-in-skip')
}

async function expectImportOffered(): Promise<void> {
  await vi.waitFor(() =>
    expect(mocks.api.getBlueskyProfileImport).toHaveBeenCalledOnce(),
  )
  await vi.waitFor(() => expect(importDialog()).not.toBeNull())
}

describe('first sign-in before the Bluesky import offer', () => {
  it('does not check the import offer while the first-sign-in check is pending', async () => {
    const check = deferred<{ show: boolean }>()
    mocks.api.getFirstSignIn.mockReturnValueOnce(check.promise)
    signIn()
    await mountBoth()
    await settle()

    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()
    expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce()
  })

  it('checks the import offer only after the first-sign-in dialog is skipped', async () => {
    signIn()
    await mountBoth()

    await vi.waitFor(() =>
      expect(byTestId('first-sign-in-dialog')).not.toBeNull(),
    )
    await settle()
    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()

    await skipFirstSignIn()

    await expectImportOffered()
  })

  it.each([
    ['the server says not to show it', () => ({ show: false })],
    [
      'the first-sign-in check fails',
      () => {
        throw new XrpcError(500, 'InternalServerError', 'boom')
      },
    ],
  ])('checks the import offer when %s', async (_case, answer) => {
    mocks.api.getFirstSignIn.mockImplementation(async () => answer())
    signIn()
    await mountBoth()

    await expectImportOffered()
    expect(byTestId('first-sign-in-dialog')).toBeNull()
    expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce()
  })

  it('still checks the import offer when recording the dismissal fails', async () => {
    mocks.api.dismissFirstSignIn.mockRejectedValue(
      new XrpcError(500, 'InternalServerError', 'boom'),
    )
    signIn()
    await mountBoth()

    await skipFirstSignIn()

    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalledOnce(),
    )
    await expectImportOffered()
  })

  it('waits for the session refresh after a verified email before checking the import offer', async () => {
    const refresh = deferred<undefined>()
    mocks.invalidate.mockImplementation(async (dependency: string) => {
      await refresh.promise
      await sveltekitInvalidate(dependency)
      if (dependency === 'app:session') signIn(['email'])
    })
    signIn([])
    await mountBoth()

    await vi.waitFor(() => expect(byTestId('verify-email-send')).not.toBeNull())
    await click('verify-email-send')
    await vi.waitFor(() =>
      expect(mocks.api.requestEmailVerification).toHaveBeenCalled(),
    )
    await settle()
    await typeCode('123456')
    await click('verify-email-confirm')
    await vi.waitFor(() =>
      expect(mocks.api.confirmEmailVerification).toHaveBeenCalledWith('123456'),
    )
    await skipFirstSignIn()

    await vi.waitFor(() =>
      expect(mocks.invalidate).toHaveBeenCalledWith('app:session'),
    )
    await settle()
    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()

    refresh.resolve(undefined)
    await settle()

    await expectImportOffered()
    await settle()
    expect(importDialog()).not.toBeNull()
  })

  it('does not check the import offer on /signup before the first-sign-in check has run', async () => {
    navigate('/signup')
    signIn()
    await mountBoth()
    await settle()

    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()

    navigate('/')
    await settle()
    await vi.waitFor(() =>
      expect(byTestId('first-sign-in-dialog')).not.toBeNull(),
    )
    await settle()
    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()

    await skipFirstSignIn()

    await expectImportOffered()
  })

  it('does not check the import offer while the first-sign-in check is pending when the offer is mounted first', async () => {
    const check = deferred<{ show: boolean }>()
    mocks.api.getFirstSignIn.mockReturnValueOnce(check.promise)
    signIn()
    await mountImportFirst()
    await settle()

    expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce()
    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()
  })

  it('waits for a confirm still in flight when the dialog is closed with Back, then for the session refresh', async () => {
    const confirm = deferred<undefined>()
    mocks.api.confirmEmailVerification.mockReturnValueOnce(confirm.promise)
    const refresh = deferred<undefined>()
    mocks.invalidate.mockImplementation(async (dependency: string) => {
      await refresh.promise
      await sveltekitInvalidate(dependency)
      if (dependency === 'app:session') signIn(['email'])
    })
    signIn([])
    await mountBoth()

    await vi.waitFor(() => expect(byTestId('verify-email-send')).not.toBeNull())
    await click('verify-email-send')
    await vi.waitFor(() => expect(byTestId('verify-email-code')).not.toBeNull())
    await typeCode('123456')
    await click('verify-email-confirm')
    await vi.waitFor(() =>
      expect(mocks.api.confirmEmailVerification).toHaveBeenCalledWith('123456'),
    )

    window.history.back()
    await settle()
    expect(byTestId('first-sign-in-dialog')).toBeNull()
    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()

    confirm.resolve(undefined)
    await vi.waitFor(() =>
      expect(mocks.invalidate).toHaveBeenCalledWith('app:session'),
    )
    await settle()
    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()

    refresh.resolve(undefined)
    await settle()

    await expectImportOffered()
  })
})
