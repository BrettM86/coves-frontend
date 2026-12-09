// @vitest-environment jsdom
/**
 * Both automatic flows mounted together, as in the root layout: a viewer who
 * qualifies for the Bluesky import offer sees it first, and the first-sign-in
 * flow opens once the offer has ended, imported or not. After an import the
 * welcome card shows the imported profile. Viewers without an offer get the
 * first-sign-in flow alone.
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
      avatar?: string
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
  invalidateAll: vi.fn(async () => {}),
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
  invalidateAll: mocks.invalidateAll,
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

const importedName = 'Alice Kite'
const importedBio = 'Kites and tides'
const importedAvatar =
  'http://localhost:3001/xrpc/com.atproto.sync.getBlob?did=did:plc:alice&cid=bafkreinewavatar'
const fields: BlueskyProfileImportField[] = [
  { field: 'displayName', bluesky: importedName, covesIsEmpty: true },
  { field: 'description', bluesky: importedBio, covesIsEmpty: true },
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
  mocks.api.importBlueskyProfile
    .mockReset()
    .mockImplementation(async (input: { fields: string[] }) => ({
      uri: `at://${did}/social.coves.actor.profile/self`,
      cid: 'bafyreiprofile',
      imported: input.fields,
    }))
  mocks.importDismiss.mockClear()
  mocks.invalidate.mockReset().mockImplementation(sveltekitInvalidate)
  mocks.invalidateAll.mockReset().mockImplementation(async () => {
    // The refreshed session carries the avatar the import copied.
    await sveltekitInvalidate('')
    signIn(['email'], importedAvatar)
  })
  mocks.logWarn.mockReset()
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  vi.useRealTimers()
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

function signIn(verifiedMethods: string[] = ['email'], avatar?: string): void {
  mocks.reactive.write('viewer', {
    type: 'authenticated',
    did,
    handle: 'alice.coves.social',
    verifiedMethods,
    avatar,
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

function welcomeDialog(): HTMLElement | null {
  return byTestId('first-sign-in-dialog')
}

/** A button in an open dialog, found by its (untranslated) label. */
function buttonLabelled(label: string): HTMLButtonElement {
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
  ].find((element) => element.textContent?.trim() === label)
  if (!found) throw new Error(`Missing button "${label}"`)
  return found
}

async function expectImportOffered(): Promise<void> {
  await vi.waitFor(() =>
    expect(mocks.api.getBlueskyProfileImport).toHaveBeenCalledOnce(),
  )
  await vi.waitFor(() => expect(importDialog()).not.toBeNull())
}

async function expectWelcomeCard(): Promise<HTMLElement> {
  await vi.waitFor(() => expect(byTestId('first-sign-in-later')).not.toBeNull())
  return required('first-sign-in-dialog')
}

async function declineImport(): Promise<void> {
  buttonLabelled('form.profile.blueskyImport.noThanks').click()
  await settle()
}

describe('Bluesky import offer before first sign-in', () => {
  it('shows the import offer first and holds the welcome dialog while it is open', async () => {
    signIn()
    await mountBoth()

    await expectImportOffered()
    await settle()
    expect(welcomeDialog()).toBeNull()
    expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce()
  })

  it('holds the welcome dialog while the import check is pending', async () => {
    const check = deferred<{
      status: string
      fields: BlueskyProfileImportField[]
    }>()
    mocks.api.getBlueskyProfileImport.mockReturnValueOnce(check.promise)
    signIn()
    await mountBoth()
    await settle()
    expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce()
    expect(welcomeDialog()).toBeNull()

    check.resolve({ status: 'noBlueskyProfile', fields: [] })

    await expectWelcomeCard()
    expect(importDialog()).toBeNull()
  })

  it('after an import, shows the welcome card with the imported profile once the session has refreshed', async () => {
    const refresh = deferred<undefined>()
    mocks.invalidateAll.mockImplementation(async () => {
      await refresh.promise
      await sveltekitInvalidate('')
      signIn(['email'], importedAvatar)
    })
    signIn()
    await mountBoth()
    await expectImportOffered()

    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
    })
    buttonLabelled('form.profile.blueskyImport.importProfile').click()
    await vi.advanceTimersByTimeAsync(4000)
    await vi.waitFor(() =>
      expect(mocks.api.importBlueskyProfile).toHaveBeenCalledWith({
        fields: ['displayName', 'description'],
      }),
    )
    expect(mocks.invalidateAll).toHaveBeenCalledOnce()
    await settle()
    expect(welcomeDialog()).toBeNull()

    refresh.resolve(undefined)
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()

    await vi.waitFor(() => expect(importDialog()).toBeNull())
    const welcome = await expectWelcomeCard()
    expect(welcome.textContent).toContain(importedName)
    expect(welcome.textContent).toContain(importedBio)
    expect(welcome.innerHTML).toContain('bafkreinewavatar')
    expect(mocks.importDismiss).not.toHaveBeenCalled()
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()

    await click('first-sign-in-later')
    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalledOnce(),
    )
  })

  it('after the offer is declined, shows the welcome card without imported values', async () => {
    signIn()
    await mountBoth()
    await expectImportOffered()

    await declineImport()

    expect(mocks.importDismiss).toHaveBeenCalledOnce()
    const welcome = await expectWelcomeCard()
    expect(importDialog()).toBeNull()
    expect(welcome.textContent).not.toContain(importedName)
    expect(mocks.api.importBlueskyProfile).not.toHaveBeenCalled()
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('opens the welcome dialog only after the closed offer has left browser history', async () => {
    let pendingBack: (() => void) | undefined
    vi.mocked(window.history.back).mockImplementation(() => {
      pendingBack = () => mocks.reactive.write('state', {})
    })
    signIn()
    await mountBoth()
    await expectImportOffered()

    await declineImport()
    await settle()
    expect(importDialog()).toBeNull()
    expect(welcomeDialog()).toBeNull()

    pendingBack?.()
    await expectWelcomeCard()
  })

  it.each([
    ['noBlueskyProfile', async () => ({ status: 'noBlueskyProfile', fields })],
    ['nothingToImport', async () => ({ status: 'nothingToImport', fields })],
    ['dismissed', async () => ({ status: 'dismissed', fields })],
    ['complete', async () => ({ status: 'complete', fields })],
    [
      'a failed check',
      async () => {
        throw new XrpcError(500, 'PDSError', 'unreachable')
      },
    ],
  ])(
    'shows only the welcome card when the import check answers %s',
    async (_case, answer) => {
      mocks.api.getBlueskyProfileImport.mockImplementation(answer)
      signIn()
      await mountBoth()

      await expectWelcomeCard()
      expect(importDialog()).toBeNull()
      expect(mocks.api.getBlueskyProfileImport).toHaveBeenCalledOnce()
      expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce()
    },
  )

  it('keeps the email step first for an unverified viewer without an offer', async () => {
    mocks.api.getBlueskyProfileImport.mockResolvedValue({
      status: 'noBlueskyProfile',
      fields: [],
    })
    signIn([])
    await mountBoth()

    await vi.waitFor(() => expect(byTestId('verify-email-send')).not.toBeNull())
    expect(importDialog()).toBeNull()

    await click('first-sign-in-email-skip')
    await expectWelcomeCard()
    expect(importDialog()).toBeNull()
  })

  it('shows the welcome card without a check when the offer was checked earlier this tab session', async () => {
    sessionStorage.setItem(`coves.blueskyImportChecked:${did}`, '1')
    signIn()
    await mountBoth()

    await expectWelcomeCard()
    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()
  })

  it('runs neither flow on /signup, then offers the import first on an allowed page', async () => {
    navigate('/signup')
    signIn()
    await mountBoth()
    await settle()
    expect(mocks.api.getBlueskyProfileImport).not.toHaveBeenCalled()
    expect(mocks.api.getFirstSignIn).not.toHaveBeenCalled()

    navigate('/')
    await expectImportOffered()
    await settle()
    expect(welcomeDialog()).toBeNull()

    await declineImport()
    await expectWelcomeCard()
  })

  it('orders the flows the same when the offer is mounted first', async () => {
    signIn()
    await mountImportFirst()
    await expectImportOffered()
    await settle()
    expect(welcomeDialog()).toBeNull()

    await declineImport()
    await expectWelcomeCard()
  })

  it('opens no welcome dialog for the old account when the viewer switches accounts during the offer', async () => {
    mocks.api.getBlueskyProfileImport
      .mockResolvedValueOnce({ status: 'offer', fields })
      .mockResolvedValue({ status: 'complete', fields })
    mocks.api.getFirstSignIn
      .mockResolvedValueOnce({ show: true })
      .mockResolvedValue({ show: false })
    signIn()
    await mountBoth()
    await expectImportOffered()

    mocks.reactive.write('viewer', {
      type: 'authenticated',
      did: `${did}other`,
      handle: 'bob.coves.social',
      verifiedMethods: ['email'],
    })
    await settle()
    await vi.waitFor(() =>
      expect(mocks.api.getBlueskyProfileImport).toHaveBeenCalledTimes(2),
    )
    await settle()

    expect(importDialog()).toBeNull()
    expect(welcomeDialog()).toBeNull()
    expect(mocks.importDismiss).not.toHaveBeenCalled()
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('checks each flow once per account in a page load', async () => {
    signIn()
    await mountBoth()
    await expectImportOffered()
    await declineImport()
    await expectWelcomeCard()
    await click('first-sign-in-later')

    navigate('/c/foo')
    await settle()
    navigate('/')
    await settle()

    expect(mocks.api.getFirstSignIn).toHaveBeenCalledOnce()
    expect(mocks.api.getBlueskyProfileImport).toHaveBeenCalledOnce()
    expect(welcomeDialog()).toBeNull()
    expect(importDialog()).toBeNull()
  })
})
