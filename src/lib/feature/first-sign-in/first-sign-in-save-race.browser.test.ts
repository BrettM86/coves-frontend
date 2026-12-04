// @vitest-environment jsdom
/**
 * The first-sign-in profile save racing an account switch: the profile input
 * is prepared asynchronously (avatar encoding), so the viewer can change
 * between pressing Save and sending the update.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateProfileInput } from '$lib/api/coves/types'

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
  profileInput: vi.fn(),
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
vi.mock('./profile-input', () => ({
  firstSignInProfileInput: mocks.profileInput,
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
  // Like a browser's back: pops only the topmost modal's history entry.
  vi.spyOn(window.history, 'back').mockImplementation(() =>
    mocks.reactive.write('state', {
      ...readState(),
      openModals: (readState().openModals ?? []).slice(0, -1),
    }),
  )
  sessionStorage.clear()
  didCounter++
  did = `did:plc:saverace${didCounter}`
  mocks.api.getFirstSignIn.mockReset().mockResolvedValue({ show: true })
  mocks.api.dismissFirstSignIn.mockReset().mockResolvedValue(undefined)
  mocks.api.requestEmailVerification.mockReset().mockResolvedValue(undefined)
  mocks.api.confirmEmailVerification.mockReset().mockResolvedValue(undefined)
  mocks.api.updateProfile.mockReset().mockResolvedValue({})
  mocks.invalidate.mockReset().mockImplementation(async () => {
    mocks.reactive.write('state', {})
  })
  mocks.profileInput.mockReset()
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

function signIn(viewerDid: string): void {
  mocks.reactive.write('viewer', {
    type: 'authenticated',
    did: viewerDid,
    handle: 'mari.coves.social',
    verifiedMethods: ['email'],
  })
}

function required<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.querySelector<T>(`[data-testid="${id}"]`)
  if (!element) throw new Error(`Missing [data-testid="${id}"]`)
  return element
}

/** Presses Next until the card flow reaches `step`. */
async function goToStep(step: string): Promise<void> {
  const form = () =>
    document.querySelector<HTMLElement>('[data-testid="first-sign-in-profile"]')
  for (let presses = 0; form()?.dataset.step !== step; presses++) {
    if (presses > 5) throw new Error(`Never reached the ${step} step`)
    required('first-sign-in-next').click()
    await settle()
  }
}

describe('FirstSignIn profile save', () => {
  it('sends no profile update when the viewer switches accounts while the input is being prepared', async () => {
    const preparation = deferred<UpdateProfileInput | null>()
    mocks.profileInput.mockReturnValueOnce(preparation.promise)
    mocks.api.getFirstSignIn
      .mockResolvedValueOnce({ show: true })
      .mockResolvedValue({ show: false })
    signIn(did)
    const FirstSignIn = (await import('./FirstSignIn.svelte')).default
    mounted = client.mount(FirstSignIn, { target, intro: false })
    await settle()
    await vi.waitFor(() =>
      expect(
        document.querySelector('[data-testid="first-sign-in-customize"]'),
      ).not.toBeNull(),
    )
    required('first-sign-in-customize').click()
    await settle()
    await goToStep('displayName')
    const nameInput = required<HTMLInputElement>('first-sign-in-display-name')
    nameInput.value = 'Mari'
    nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    await goToStep('review')
    required('first-sign-in-save').click()
    await settle()
    await vi.waitFor(() => expect(mocks.profileInput).toHaveBeenCalledOnce())

    signIn(`${did}other`)
    await settle()
    await vi.waitFor(() =>
      expect(mocks.api.getFirstSignIn).toHaveBeenCalledTimes(2),
    )
    preparation.resolve({ displayName: 'Mari' })
    await settle()

    expect(mocks.api.updateProfile).not.toHaveBeenCalled()
  })
})
