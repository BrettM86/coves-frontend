// @vitest-environment jsdom
/**
 * The first-sign-in flow mounted in the root layout: after sign-in, off the
 * sign-in and OAuth pages, it asks the server once per account and opens the
 * dialog only when the server says to show it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AVATAR_POOL,
  DEFAULT_AVATAR_TINTS,
  defaultAvatar,
} from '$lib/app/util/default-avatar'
import en from '$lib/app/state/i18n/en.json'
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
vi.mock('$env/dynamic/public', () => ({
  env: { PUBLIC_INSTANCE_URL: 'http://127.0.0.1:8080' },
}))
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
// The flow alone: no Bluesky import offer is mounted to wait for.
vi.mock('./gate.svelte', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./gate.svelte')>()),
  importOfferEnded: () => true,
}))
vi.mock('$lib/app/util/log', () => ({
  log: { warn: mocks.logWarn, error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => mocks.api,
  getClient: vi.fn(),
  site: { data: undefined },
}))

const firstSignInCopy: Record<string, string> = en.firstSignIn
const translate = (key: string) =>
  key.startsWith('firstSignIn.')
    ? (firstSignInCopy[key.slice('firstSignIn.'.length)] ?? key)
    : key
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

function signInWithVerifiedMethods(
  verifiedMethods: string[] | undefined,
  viewerDid: string = did,
): void {
  mocks.reactive.write('viewer', {
    type: 'authenticated',
    did: viewerDid,
    handle: 'mari.coves.social',
    ...(verifiedMethods === undefined ? {} : { verifiedMethods }),
  })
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

async function typeInto(id: string, value: string): Promise<void> {
  const input = required<HTMLInputElement>(id)
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}

/** The welcome card's slot for a profile field, a button in this dialog. */
function cardSlot(field: string): HTMLElement {
  return (
    required(`first-sign-in-card`).querySelector<HTMLElement>(
      `[data-pick="${field}"]`,
    ) ?? fail(`Missing the ${field} card slot`)
  )
}

function fail(message: string): never {
  throw new Error(message)
}

/** The profile step the card flow is on (its form's data-step). */
function profileStep(): string | undefined {
  return byTestId('first-sign-in-profile')?.dataset.step
}

async function selectField(field: string): Promise<void> {
  cardSlot(field).click()
  await settle()
}

/** Mounts the flow for the viewer and waits for the given step element. */
async function openAt(
  verifiedMethods: string[] | undefined,
  stepTestId: string,
): Promise<void> {
  signInWithVerifiedMethods(verifiedMethods)
  await mountFirstSignIn()
  if (stepTestId === 'first-sign-in-profile') {
    await vi.waitFor(() =>
      expect(byTestId('first-sign-in-customize')).not.toBeNull(),
    )
    await click('first-sign-in-customize')
  }
  await vi.waitFor(() => expect(byTestId(stepTestId)).not.toBeNull())
}

/** The kit Modal's corner close button around the first-sign-in dialog. */
function firstSignInCloseButton(): HTMLButtonElement {
  const modal = firstSignInDialog()?.closest('[role="dialog"]')
  const button = modal?.querySelector<HTMLButtonElement>(
    ':scope > div > button[aria-label]',
  )
  if (!button) throw new Error('Missing the first-sign-in modal close button')
  return button
}

describe('FirstSignIn email step', () => {
  it('starts on the email step for an unverified viewer and moves to the profile invitation after confirming the code', async () => {
    await openAt([], 'verify-email-send')
    expect(byTestId('first-sign-in-customize')).toBeNull()

    await click('verify-email-send')
    await vi.waitFor(() =>
      expect(mocks.api.requestEmailVerification).toHaveBeenCalled(),
    )
    await vi.waitFor(() => expect(byTestId('verify-email-code')).not.toBeNull())
    await typeInto('verify-email-code', '123456')
    await click('verify-email-confirm')

    await vi.waitFor(() =>
      expect(mocks.api.confirmEmailVerification).toHaveBeenCalledWith('123456'),
    )
    await vi.waitFor(() =>
      expect(byTestId('first-sign-in-customize')).not.toBeNull(),
    )
  })

  it.each([
    { label: 'verified email', verifiedMethods: ['email'] },
    { label: 'no verified-methods list', verifiedMethods: undefined },
  ])(
    'starts on the profile invitation for a viewer with $label',
    async ({ verifiedMethods }) => {
      await openAt(verifiedMethods, 'first-sign-in-customize')

      expect(byTestId('verify-email-send')).toBeNull()
    },
  )

  it('sends another code from the code step', async () => {
    await openAt([], 'verify-email-send')
    await click('verify-email-send')
    await vi.waitFor(() =>
      expect(byTestId('verify-email-resend')).not.toBeNull(),
    )

    await click('verify-email-resend')

    await vi.waitFor(() =>
      expect(mocks.api.requestEmailVerification).toHaveBeenCalledTimes(2),
    )
  })

  it('stays on the email step and shows the error when the code is wrong', async () => {
    mocks.api.confirmEmailVerification.mockRejectedValue(
      new XrpcError(400, 'InvalidEmailCode', 'wrong code'),
    )
    await openAt([], 'verify-email-send')
    await click('verify-email-send')
    await vi.waitFor(() => expect(byTestId('verify-email-code')).not.toBeNull())
    await typeInto('verify-email-code', '123456')

    await click('verify-email-confirm')

    await vi.waitFor(() =>
      expect(byTestId('verify-email-error')).not.toBeNull(),
    )
    expect(byTestId('first-sign-in-customize')).toBeNull()
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('moves to the profile invitation without recording a dismissal when the email step is skipped', async () => {
    await openAt([], 'first-sign-in-email-skip')

    await click('first-sign-in-email-skip')

    await vi.waitFor(() =>
      expect(byTestId('first-sign-in-customize')).not.toBeNull(),
    )
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('refreshes the session after the flow finishes with a verified email', async () => {
    await openAt([], 'verify-email-send')
    await click('verify-email-send')
    await vi.waitFor(() => expect(byTestId('verify-email-code')).not.toBeNull())
    await typeInto('verify-email-code', '123456')
    await click('verify-email-confirm')
    await vi.waitFor(() =>
      expect(byTestId('first-sign-in-customize')).not.toBeNull(),
    )

    await click('first-sign-in-later')

    await vi.waitFor(() =>
      expect(mocks.invalidate).toHaveBeenCalledWith('app:session'),
    )
  })
})

describe('FirstSignIn profile step', () => {
  it('saves the entered display name, records the dismissal and closes', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')

    await click('first-sign-in-save')

    await vi.waitFor(() =>
      expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
    )
    expect(mocks.api.updateProfile.mock.calls[0]?.[0]).toStrictEqual({
      displayName: 'Mari',
    })
    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalled(),
    )
    await vi.waitFor(() => expect(firstSignInDialog()).toBeNull())
    expect(mocks.invalidate).toHaveBeenCalledWith('app:session')
  })

  it('finishes without a profile update when Save is pressed with nothing entered', async () => {
    await openAt(['email'], 'first-sign-in-profile')

    await click('first-sign-in-save')

    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalled(),
    )
    await vi.waitFor(() => expect(firstSignInDialog()).toBeNull())
    expect(mocks.api.updateProfile).not.toHaveBeenCalled()
  })

  it('offers optional customization or an immediate exit once signed in', async () => {
    await openAt(['email'], 'first-sign-in-customize')
    expect(
      firstSignInDialog()?.closest('[role="dialog"]')?.querySelector('h1')
        ?.textContent,
    ).toMatch(/you[’']re signed in/i)
    expect(required('first-sign-in-customize').textContent?.trim()).toBe(
      'Customize profile',
    )
    expect(required('first-sign-in-later').textContent?.trim()).toBe(
      'Do this later',
    )
    expect(byTestId('first-sign-in-profile')).toBeNull()

    await click('first-sign-in-later')

    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalled(),
    )
    await vi.waitFor(() => expect(firstSignInDialog()).toBeNull())
    expect(mocks.api.updateProfile).not.toHaveBeenCalled()
  })

  it('shows the error and stays open without a dismissal when the profile update fails', async () => {
    mocks.api.updateProfile.mockRejectedValue(
      new XrpcError(500, 'InternalServerError', 'boom'),
    )
    await openAt(['email'], 'first-sign-in-profile')
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')

    await click('first-sign-in-save')

    await vi.waitFor(() =>
      expect(byTestId('first-sign-in-error')).not.toBeNull(),
    )
    expect(firstSignInDialog()).not.toBeNull()
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('records the dismissal when closed from the modal close button', async () => {
    await openAt(['email'], 'first-sign-in-profile')

    firstSignInCloseButton().click()
    await settle()

    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalled(),
    )
    await vi.waitFor(() => expect(firstSignInDialog()).toBeNull())
  })

  it('cannot be closed by the close button or Escape while there are edits', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    expect(() => firstSignInCloseButton()).not.toThrow()
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await settle()

    expect(() => firstSignInCloseButton()).toThrow()
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    await settle()

    expect(firstSignInDialog()).not.toBeNull()
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('still closes when recording the dismissal fails', async () => {
    mocks.api.dismissFirstSignIn.mockRejectedValue(
      new XrpcError(500, 'InternalServerError', 'boom'),
    )
    await openAt(['email'], 'first-sign-in-profile')

    await click('first-sign-in-skip')

    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalled(),
    )
    await vi.waitFor(() => expect(firstSignInDialog()).toBeNull())
  })

  it('records no dismissal for the old account when a save finishes after switching accounts', async () => {
    const save = deferred<object>()
    mocks.api.getFirstSignIn
      .mockResolvedValueOnce({ show: true })
      .mockResolvedValue({ show: false })
    mocks.api.updateProfile.mockReturnValueOnce(save.promise)
    await openAt(['email'], 'first-sign-in-profile')
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await click('first-sign-in-save')
    await vi.waitFor(() =>
      expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
    )

    signInWithVerifiedMethods(['email'], `${did}other`)
    await settle()
    save.resolve({})
    await settle()

    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('ends only the new account flow when the old account dismissal finishes after switching', async () => {
    const dismiss = deferred<undefined>()
    mocks.api.dismissFirstSignIn.mockReturnValueOnce(dismiss.promise)
    await openAt(['email'], 'first-sign-in-profile')
    await click('first-sign-in-skip')
    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalledOnce(),
    )

    signInWithVerifiedMethods(['email'], `${did}other`)
    await settle()
    await vi.waitFor(() =>
      expect(mocks.api.getFirstSignIn).toHaveBeenCalledTimes(2),
    )
    await vi.waitFor(() => expect(firstSignInDialog()).not.toBeNull())

    dismiss.resolve(undefined)
    await settle()

    expect(firstSignInDialog()).not.toBeNull()
  })

  describe('avatar and banner', () => {
    beforeEach(() => {
      const BrowserURL = URL
      let objectUrl = 0
      vi.stubGlobal(
        'URL',
        class extends BrowserURL {
          static createObjectURL = vi.fn(
            () => `blob:first-sign-in-${++objectUrl}`,
          )
          static revokeObjectURL = vi.fn()
        },
      )
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      )
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    /** Chooses an image file and returns the cropper dialog it opens. */
    async function chooseAvatar(
      file: File,
      inputTestId = 'first-sign-in-avatar-input',
      cropTitle = 'form.profile.cropAvatar',
    ): Promise<HTMLElement> {
      const input = required<HTMLInputElement>(inputTestId)
      Object.defineProperty(input, 'files', {
        value: [file],
        configurable: true,
      })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await settle()

      return await vi.waitFor(() => {
        const cropDialog = [
          ...document.querySelectorAll<HTMLElement>('[role="dialog"]'),
        ].find((dialog) =>
          dialog.querySelector('h1')?.textContent?.includes(cropTitle),
        )
        if (!cropDialog) throw new Error(`Missing ${cropTitle} dialog`)
        return cropDialog
      })
    }

    function cropDialogButton(
      cropDialog: HTMLElement,
      label: string,
    ): HTMLButtonElement {
      const element = [...cropDialog.querySelectorAll('button')].find(
        (candidate) => candidate.textContent?.trim() === label,
      )
      if (!element) throw new Error(`Missing button: ${label}`)
      return element
    }

    /** Applies the crop with the canvas producing the given bytes. */
    async function applyCrop(
      cropDialog: HTMLElement,
      cropped: Blob,
    ): Promise<unknown> {
      const cropSource = cropDialog.querySelector<HTMLImageElement>(
        'img[alt="form.profile.cropSource"], img[alt="community.general.cropBannerSource"]',
      )
      if (!cropSource) throw new Error('Missing crop source image')
      cropSource.dispatchEvent(new Event('load'))

      const selection = await vi.waitFor(() => {
        const element = cropDialog.querySelector<
          HTMLElement & {
            $toCanvas: () => Promise<{
              toBlob: (callback: (blob: Blob | null) => void) => void
            }>
          }
        >('cropper-selection')
        if (!element) throw new Error('Missing crop selection')
        return element
      })
      const toCanvas = vi.fn(async () => ({
        toBlob: (callback: (blob: Blob | null) => void) => callback(cropped),
      }))
      selection.$toCanvas = toCanvas

      cropDialogButton(cropDialog, 'form.profile.applyCrop').click()
      await vi.waitFor(() => expect(cropDialog.isConnected).toBe(false))
      await settle()
      return toCanvas
    }

    it('saves the cropped avatar, not the chosen file', async () => {
      await openAt(['email'], 'first-sign-in-profile')
      const cropDialog = await chooseAvatar(
        new File(['source-avatar'], 'portrait.png', { type: 'image/png' }),
      )
      await applyCrop(
        cropDialog,
        new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], {
          type: 'image/webp',
        }),
      )

      await click('first-sign-in-save')

      await vi.waitFor(() =>
        expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
      )
      expect(mocks.api.updateProfile.mock.calls[0]?.[0]).toStrictEqual({
        avatarBlob: 'UklGRg==',
        avatarMimeType: 'image/webp',
      })
    })

    it('shows the cropped avatar in the card while filling it in', async () => {
      await openAt(['email'], 'first-sign-in-profile')
      const cropDialog = await chooseAvatar(
        new File(['source-avatar'], 'portrait.png', { type: 'image/png' }),
      )
      await applyCrop(
        cropDialog,
        new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], {
          type: 'image/webp',
        }),
      )

      const sources = [
        ...required('first-sign-in-card').querySelectorAll('img'),
      ].map((image) => image.getAttribute('src'))
      expect(sources).toEqual([expect.stringMatching(/^blob:first-sign-in-/)])
    })

    it('crops a banner at 3:1 and saves it with the other entered fields', async () => {
      await openAt(['email'], 'first-sign-in-profile')
      await selectField('description')
      await typeInto('first-sign-in-bio', 'Hello')
      await selectField('banner')
      const cropDialog = await chooseAvatar(
        new File(['source-banner'], 'banner.png', { type: 'image/png' }),
        'first-sign-in-banner-input',
        'community.general.cropBanner',
      )
      const toCanvas = await applyCrop(
        cropDialog,
        new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], {
          type: 'image/webp',
        }),
      )
      expect(toCanvas).toHaveBeenCalledWith({ width: 1500, height: 500 })

      await click('first-sign-in-save')

      await vi.waitFor(() =>
        expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
      )
      expect(mocks.api.updateProfile.mock.calls[0]?.[0]).toStrictEqual({
        description: 'Hello',
        bannerBlob: 'UklGRg==',
        bannerMimeType: 'image/webp',
      })
    })

    it('opens the native chooser from Upload an avatar and saves the crop', async () => {
      await openAt(['email'], 'first-sign-in-profile')
      const avatarInput = required<HTMLInputElement>(
        'first-sign-in-avatar-input',
      )
      const opened = vi.spyOn(avatarInput, 'click')
      cropDialogButton(
        required('first-sign-in-profile'),
        'Upload an avatar',
      ).click()
      expect(opened).toHaveBeenCalledOnce()

      await settle()
      const cropDialog = await chooseAvatar(
        new File(['source-avatar'], 'portrait.png', { type: 'image/png' }),
      )
      await applyCrop(
        cropDialog,
        new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], {
          type: 'image/webp',
        }),
      )
      expect(cardSlot('avatar').getAttribute('aria-label')).toBe(
        'profileCard.changeAvatar',
      )

      await click('first-sign-in-save')

      await vi.waitFor(() =>
        expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
      )
      expect(mocks.api.updateProfile.mock.calls[0]?.[0]).toStrictEqual({
        avatarBlob: 'UklGRg==',
        avatarMimeType: 'image/webp',
      })
    })

    it('shows avatar controls from the card and cancels choosing a preset without changing the draft', async () => {
      await openAt(['email'], 'first-sign-in-profile')
      await selectField('description')
      const preview = cardSlot('avatar').querySelector('img')?.src
      const nativeChooser = vi.spyOn(
        required<HTMLInputElement>('first-sign-in-avatar-input'),
        'click',
      )
      cardSlot('avatar').click()
      await settle()
      expect(nativeChooser).not.toHaveBeenCalled()
      expect(byTestId('avatar-preset-picker')).toBeNull()
      const editor = required('first-sign-in-profile')
      expect(cropDialogButton(editor, 'Upload an avatar')).toBeDefined()
      cropDialogButton(editor, 'Choose an avatar').click()
      await settle()
      const picker = required('avatar-preset-picker')
      const choices = [
        ...picker.querySelectorAll<HTMLInputElement>('input[data-avatar-slug]'),
      ]
      expect(choices).toHaveLength(39)
      expect(
        new Set(choices.map((choice) => choice.dataset.avatarSlug)),
      ).toEqual(new Set(DEFAULT_AVATAR_POOL))
      for (const choice of choices) {
        expect(
          choice.labels?.[0]?.querySelector('img')?.getAttribute('src'),
        ).toContain(`/img/default-avatars/v1/${choice.dataset.avatarSlug}.webp`)
      }
      choices[0].click()
      await click('avatar-preset-cancel')
      expect(byTestId('avatar-preset-picker')).toBeNull()
      expect(cardSlot('avatar').querySelector('img')?.src).toBe(preview)
      await click('first-sign-in-save')
      expect(mocks.api.updateProfile).not.toHaveBeenCalled()
    })

    it('offers eight named tint swatches and saves the selected tint with the picture', async () => {
      await openAt(['email'], 'first-sign-in-profile')
      cropDialogButton(
        required('first-sign-in-profile'),
        'Choose an avatar',
      ).click()
      await settle()
      const picker = required('avatar-preset-picker')
      const choice = picker.querySelector<HTMLInputElement>(
        'input[data-avatar-slug="whale"]',
      )
      if (!choice) throw new Error('Missing whale preset')
      choice.click()
      const radios = [
        ...picker.querySelectorAll<HTMLInputElement>(
          'input[type="radio"][name="avatar-tint"]',
        ),
      ]
      expect(radios.map((radio) => radio.value.toUpperCase())).toEqual(
        DEFAULT_AVATAR_TINTS,
      )
      expect(
        radios.map(
          (radio) =>
            radio.getAttribute('aria-label') ??
            radio.labels?.[0]?.textContent?.trim(),
        ),
      ).toEqual([
        'Peach',
        'Sage',
        'Sky',
        'Lavender',
        'Sand',
        'Seafoam',
        'Rose',
        'Mist',
      ])
      expect(picker.querySelector('input[type="color"]')).toBeNull()
      const selectedTint = DEFAULT_AVATAR_TINTS[6]
      radios[6].click()
      await settle()

      const fills: string[] = []
      const context = {
        fillStyle: '',
        fillRect() {
          fills.push(this.fillStyle)
        },
        drawImage: vi.fn(),
      }
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        context as unknown as CanvasRenderingContext2D,
      )
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
        (callback, type) => callback(new Blob(['preset-avatar'], { type })),
      )
      vi.stubGlobal(
        'Image',
        class {
          src = ''
          async decode() {}
        },
      )
      await click('avatar-preset-apply')
      await vi.waitFor(() =>
        expect(byTestId('avatar-preset-picker')).toBeNull(),
      )
      expect(fills.map((value) => value.toUpperCase())).toContain(selectedTint)
      // Same-origin path: a page served from another origin than
      // PUBLIC_INSTANCE_URL would otherwise taint the canvas.
      expect(context.drawImage.mock.calls[0]?.[0].src).toBe(
        '/img/default-avatars/v1/whale.webp',
      )
      expect(
        cardSlot('avatar').querySelector('img')?.getAttribute('src'),
      ).toMatch(/^blob:first-sign-in-/)
      cropDialogButton(
        required('first-sign-in-profile'),
        'Choose an avatar',
      ).click()
      await settle()
      const reopened = required('avatar-preset-picker')
      expect(
        reopened.querySelector<HTMLInputElement>(
          'input[data-avatar-slug="whale"]',
        )?.checked,
      ).toBe(true)
      expect(
        reopened
          .querySelector<HTMLInputElement>('input[name="avatar-tint"]:checked')
          ?.value.toUpperCase(),
      ).toBe(selectedTint)
      await click('avatar-preset-cancel')
      await click('first-sign-in-save')
      await vi.waitFor(() =>
        expect(mocks.api.updateProfile).toHaveBeenCalledWith({
          avatarBlob: 'cHJlc2V0LWF2YXRhcg==',
          avatarMimeType: 'image/png',
        }),
      )
    })

    it('reveals banner upload on selection and opens the native chooser from its button', async () => {
      await openAt(['email'], 'first-sign-in-profile')
      const bannerInput = required<HTMLInputElement>(
        'first-sign-in-banner-input',
      )
      const opened: EventTarget[] = []
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(
        function (this: HTMLInputElement) {
          opened.push(this)
        },
      )

      cardSlot('banner').click()

      await settle()
      expect(opened).toHaveLength(0)
      expect(profileStep()).toBe('banner')
      cropDialogButton(
        required('first-sign-in-profile'),
        'Choose a banner',
      ).click()
      expect(opened).toEqual([bannerInput])
      const cropDialog = await chooseAvatar(
        new File(['source-banner'], 'banner.png', { type: 'image/png' }),
        'first-sign-in-banner-input',
        'community.general.cropBanner',
      )
      await applyCrop(
        cropDialog,
        new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], {
          type: 'image/webp',
        }),
      )
      expect(cardSlot('banner').getAttribute('aria-label')).toBe(
        'profileCard.changeBanner',
      )
      expect(
        cardSlot('banner').querySelector('img')?.getAttribute('src'),
      ).toMatch(/^blob:first-sign-in-/)
    })

    it('keeps the flow open and drops the avatar when cropping is cancelled', async () => {
      await openAt(['email'], 'first-sign-in-profile')
      const cropDialog = await chooseAvatar(
        new File(['source-avatar'], 'portrait.png', { type: 'image/png' }),
      )

      cropDialogButton(cropDialog, 'common.cancel').click()
      await vi.waitFor(() => expect(cropDialog.isConnected).toBe(false))
      await settle()

      expect(firstSignInDialog()).not.toBeNull()
      expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()

      await click('first-sign-in-save')

      await vi.waitFor(() =>
        expect(mocks.api.dismissFirstSignIn).toHaveBeenCalled(),
      )
      expect(mocks.api.updateProfile).not.toHaveBeenCalled()
    })
  })
})

describe('FirstSignIn card editor', () => {
  function card(): HTMLElement {
    return required('first-sign-in-card')
  }

  /** The card slot outlined as the one being filled, by its grid area. */
  function activeSlot(): string | undefined {
    const slot = card().querySelector<HTMLElement>('[data-active]')
    return slot?.className.match(/\[grid-area:(\w+)\]/)?.[1]
  }

  it('makes every card slot a keyboard-reachable button marked with a plus while empty', async () => {
    await openAt(['email'], 'first-sign-in-profile')

    const slots = ['avatar', 'banner', 'displayName', 'description'].map(
      cardSlot,
    )
    for (const slot of slots) {
      expect(slot.tagName).toBe('BUTTON')
      expect(slot.getAttribute('type')).toBe('button')
      expect(slot.tabIndex).toBe(0)
    }
    expect(cardSlot('avatar').getAttribute('aria-label')).toBe(
      'profileCard.addAvatar',
    )
    expect(cardSlot('banner').getAttribute('aria-label')).toBe(
      'profileCard.addBanner',
    )
    expect(cardSlot('displayName').textContent?.trim()).toBe(
      'profileCard.addDisplayName',
    )
    expect(cardSlot('description').textContent?.trim()).toBe(
      'profileCard.addBio',
    )
    for (const slot of slots) expect(slot.querySelector('svg')).not.toBeNull()
  })

  it('drops the plus from a text slot once it is filled and names it for editing', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await selectField('description')
    await typeInto('first-sign-in-bio', 'Likes boats')

    const name = cardSlot('displayName')
    expect(name.querySelector('svg')).toBeNull()
    expect(name.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'profileCard.editDisplayName: Mari',
    )
    const bioSlot = cardSlot('description')
    expect(bioSlot.querySelector('svg')).toBeNull()
    expect(bioSlot.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'profileCard.editBio: Likes boats',
    )
  })

  it('focuses the display name and restores its draft when its slot is revisited', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await selectField('description')

    cardSlot('displayName').click()

    expect(profileStep()).toBe('displayName')
    const input = required<HTMLInputElement>('first-sign-in-display-name')
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('Mari')
  })

  it('jumps from the avatar step to the bio and focuses it when its slot is clicked', async () => {
    await openAt(['email'], 'first-sign-in-profile')

    cardSlot('description').click()

    expect(profileStep()).toBe('description')
    expect(document.activeElement).toBe(required('first-sign-in-bio'))
    await settle()
    expect(activeSlot()).toBe('bio')
  })

  it.each([
    ['generated', undefined, undefined],
    [
      'account',
      'https://pictures.coves.test/mari.png',
      'https://pictures.coves.test/banner.png',
    ],
  ])(
    'keeps the %s avatar and banner when customization opens',
    async (_, avatar, bannerUrl) => {
      signInWithVerifiedMethods(['email'])
      mocks.reactive.write('viewer', {
        ...readViewer(),
        avatar,
        banner: bannerUrl,
      })
      await mountFirstSignIn()
      await vi.waitFor(() =>
        expect(byTestId('first-sign-in-customize')).not.toBeNull(),
      )
      const welcome = required('first-sign-in-dialog')
      const image = welcome
        .querySelector('[class*="grid-area:avatar"] img')
        ?.getAttribute('src')
      expect(image).toBe(avatar ?? defaultAvatar(did).url)
      const banner = welcome.querySelector('svg:has(radialGradient)')?.outerHTML
      if (bannerUrl)
        expect(
          welcome
            .querySelector('[class*="grid-area:banner"] img')
            ?.getAttribute('src'),
        ).toBe(bannerUrl)
      else expect(banner).toBeTruthy()

      await click('first-sign-in-customize')
      expect(profileStep()).toBe('avatar')
      expect(card().textContent?.replace(/\s+/g, ' ')).toContain(
        '@mari.coves.social',
      )
      expect(cardSlot('avatar').querySelector('img')?.getAttribute('src')).toBe(
        image,
      )
      if (bannerUrl)
        expect(
          cardSlot('banner').querySelector('img')?.getAttribute('src'),
        ).toBe(bannerUrl)
      else
        expect(
          cardSlot('banner').querySelector('svg:has(radialGradient)')
            ?.outerHTML,
        ).toBe(banner)
      expect(activeSlot()).toBe('avatar')
      expect(byTestId('first-sign-in-back')).toBeNull()
      expect(byTestId('first-sign-in-save')).not.toBeNull()
    },
  )

  it('selects fields in any order and offers immediate save without wizard navigation', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    for (const [field, slot] of [
      ['avatar', 'avatar'],
      ['banner', 'banner'],
      ['description', 'bio'],
      ['displayName', 'name'],
    ]) {
      await selectField(field)
      expect(profileStep()).toBe(field)
      expect(activeSlot()).toBe(slot)
      expect(byTestId('first-sign-in-back')).toBeNull()
      expect(byTestId('first-sign-in-next')).toBeNull()
      expect(required('first-sign-in-profile').textContent).not.toMatch(
        /(?:\d|\{\{number\}\}) of (?:\d|\{\{count\}\})|\breview\b/i,
      )
      expect(required<HTMLButtonElement>('first-sign-in-save').disabled).toBe(
        false,
      )
      expect(required('first-sign-in-skip').textContent?.trim()).toBe(
        'Do this later',
      )
    }
  })

  it('shows the name and bio on the card as they are typed', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    expect(card().textContent).toContain('Mari')

    await selectField('description')
    await typeInto('first-sign-in-bio', 'Likes boats')

    expect(card().textContent).toContain('Likes boats')
    expect(card().textContent).toContain('Mari')
  })

  it('preserves edits across field changes and saves both drafts from the name field', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await selectField('description')
    await typeInto('first-sign-in-bio', 'Likes boats')
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await selectField('banner')
    await selectField('displayName')
    expect(required<HTMLInputElement>('first-sign-in-display-name').value).toBe(
      'Mari',
    )
    expect(card().textContent).toContain('Likes boats')

    await click('first-sign-in-save')

    await vi.waitFor(() =>
      expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
    )
    expect(mocks.api.updateProfile.mock.calls[0]?.[0]).toStrictEqual({
      displayName: 'Mari',
      description: 'Likes boats',
    })
    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalledOnce(),
    )
  })

  it('names the save and discard actions as soon as there are edits', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')

    expect(required('first-sign-in-save').textContent?.trim()).toBe(
      'Save profile',
    )
    expect(required('first-sign-in-skip').textContent?.trim()).toBe(
      'Discard changes',
    )
    await click('first-sign-in-skip')

    await vi.waitFor(() => expect(firstSignInDialog()).toBeNull())
    expect(mocks.api.dismissFirstSignIn).toHaveBeenCalledOnce()
    expect(mocks.api.updateProfile).not.toHaveBeenCalled()
  })
})

describe('FirstSignIn closed with Back while a request is in flight', () => {
  it('refreshes the session once a confirm still in flight succeeds', async () => {
    const confirm = deferred<undefined>()
    mocks.api.confirmEmailVerification.mockReturnValueOnce(confirm.promise)
    await openAt([], 'verify-email-send')
    await click('verify-email-send')
    await vi.waitFor(() => expect(byTestId('verify-email-code')).not.toBeNull())
    await typeInto('verify-email-code', '123456')
    await click('verify-email-confirm')
    await vi.waitFor(() =>
      expect(mocks.api.confirmEmailVerification).toHaveBeenCalledWith('123456'),
    )

    window.history.back()
    await settle()
    confirm.resolve(undefined)

    await vi.waitFor(() =>
      expect(mocks.invalidate).toHaveBeenCalledWith('app:session'),
    )
  })

  it('refreshes the session once a profile save still in flight succeeds', async () => {
    const save = deferred<object>()
    mocks.api.updateProfile.mockReturnValueOnce(save.promise)
    await openAt(['email'], 'first-sign-in-profile')
    await selectField('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await click('first-sign-in-save')
    await vi.waitFor(() =>
      expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
    )

    window.history.back()
    await settle()
    save.resolve({})

    await vi.waitFor(() =>
      expect(mocks.invalidate).toHaveBeenCalledWith('app:session'),
    )
  })
})
