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

/** Presses Next until the card flow reaches `step`. */
async function goToStep(step: string): Promise<void> {
  for (let presses = 0; profileStep() !== step; presses++) {
    if (presses > 5) throw new Error(`Never reached the ${step} step`)
    await click('first-sign-in-next')
  }
}

/** Goes to the review and presses Skip, ending the flow without saving. */
async function skipFlow(): Promise<void> {
  await goToStep('review')
  await click('first-sign-in-skip')
}

/** Goes to the review and presses Save. */
async function saveFlow(): Promise<void> {
  await goToStep('review')
  await click('first-sign-in-save')
}

/** Mounts the flow for the viewer and waits for the given step element. */
async function openAt(
  verifiedMethods: string[] | undefined,
  stepTestId: string,
): Promise<void> {
  signInWithVerifiedMethods(verifiedMethods)
  await mountFirstSignIn()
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
  it('starts on the email step for an unverified viewer and moves to the profile step after confirming the code', async () => {
    await openAt([], 'verify-email-send')
    expect(byTestId('first-sign-in-profile')).toBeNull()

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
      expect(byTestId('first-sign-in-profile')).not.toBeNull(),
    )
  })

  it.each([
    { label: 'verified email', verifiedMethods: ['email'] },
    { label: 'no verified-methods list', verifiedMethods: undefined },
  ])(
    'starts on the profile step for a viewer with $label',
    async ({ verifiedMethods }) => {
      await openAt(verifiedMethods, 'first-sign-in-profile')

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
    expect(byTestId('first-sign-in-profile')).toBeNull()
    expect(mocks.api.dismissFirstSignIn).not.toHaveBeenCalled()
  })

  it('moves to the profile step without recording a dismissal when the email step is skipped', async () => {
    await openAt([], 'first-sign-in-email-skip')

    await click('first-sign-in-email-skip')

    await vi.waitFor(() =>
      expect(byTestId('first-sign-in-profile')).not.toBeNull(),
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
      expect(byTestId('first-sign-in-profile')).not.toBeNull(),
    )

    await skipFlow()

    await vi.waitFor(() =>
      expect(mocks.invalidate).toHaveBeenCalledWith('app:session'),
    )
  })
})

describe('FirstSignIn profile step', () => {
  it('saves the entered display name, records the dismissal and closes', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')

    await saveFlow()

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

    await saveFlow()

    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalled(),
    )
    await vi.waitFor(() => expect(firstSignInDialog()).toBeNull())
    expect(mocks.api.updateProfile).not.toHaveBeenCalled()
  })

  it('records the dismissal and closes without a profile update when skipped', async () => {
    await openAt(['email'], 'first-sign-in-profile')

    await skipFlow()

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
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')

    await saveFlow()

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

  it('still closes when recording the dismissal fails', async () => {
    mocks.api.dismissFirstSignIn.mockRejectedValue(
      new XrpcError(500, 'InternalServerError', 'boom'),
    )
    await openAt(['email'], 'first-sign-in-profile')

    await skipFlow()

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
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await saveFlow()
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
    await skipFlow()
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
        'img[alt="form.profile.cropSource"]',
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

      await saveFlow()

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
      await goToStep('description')
      await typeInto('first-sign-in-bio', 'Hello')
      await goToStep('banner')
      const cropDialog = await chooseAvatar(
        new File(['source-banner'], 'banner.png', { type: 'image/png' }),
        'first-sign-in-banner-input',
        'form.profile.cropBanner',
      )
      const toCanvas = await applyCrop(
        cropDialog,
        new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], {
          type: 'image/webp',
        }),
      )
      expect(toCanvas).toHaveBeenCalledWith({ width: 1500, height: 500 })

      await saveFlow()

      await vi.waitFor(() =>
        expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
      )
      expect(mocks.api.updateProfile.mock.calls[0]?.[0]).toStrictEqual({
        description: 'Hello',
        bannerBlob: 'UklGRg==',
        bannerMimeType: 'image/webp',
      })
    })

    it('opens the avatar chooser from the card on the review, in the same click, and saves the crop', async () => {
      await openAt(['email'], 'first-sign-in-profile')
      await goToStep('review')
      const avatarInput = required<HTMLInputElement>(
        'first-sign-in-avatar-input',
      )
      const opened: EventTarget[] = []
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(
        function (this: HTMLInputElement) {
          opened.push(this)
        },
      )

      cardSlot('avatar').click()

      // Synchronously, inside the click: browsers only open a file chooser
      // during the user gesture.
      expect(opened).toEqual([avatarInput])
      expect(profileStep()).toBe('avatar')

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

      await saveFlow()

      await vi.waitFor(() =>
        expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
      )
      expect(mocks.api.updateProfile.mock.calls[0]?.[0]).toStrictEqual({
        avatarBlob: 'UklGRg==',
        avatarMimeType: 'image/webp',
      })
    })

    it('opens the banner chooser from the card on the first step and crops a banner', async () => {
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

      expect(opened).toEqual([bannerInput])
      expect(profileStep()).toBe('banner')

      await settle()
      const cropDialog = await chooseAvatar(
        new File(['source-banner'], 'banner.png', { type: 'image/png' }),
        'first-sign-in-banner-input',
        'form.profile.cropBanner',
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

      await saveFlow()

      await vi.waitFor(() =>
        expect(mocks.api.dismissFirstSignIn).toHaveBeenCalled(),
      )
      expect(mocks.api.updateProfile).not.toHaveBeenCalled()
    })
  })
})

describe('FirstSignIn profile card steps', () => {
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
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await goToStep('description')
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

  it('jumps from the review to the display name and focuses it when its slot is clicked', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await goToStep('review')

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

  it('starts on the avatar with a card that is empty except the handle', async () => {
    await openAt(['email'], 'first-sign-in-profile')

    expect(profileStep()).toBe('avatar')
    expect(card().textContent?.replace(/\s+/g, ' ')).toContain(
      '@mari.coves.social',
    )
    expect(card().querySelectorAll('img')).toHaveLength(0)
    expect(activeSlot()).toBe('avatar')
    expect(byTestId('first-sign-in-back')).toBeNull()
    expect(byTestId('first-sign-in-save')).toBeNull()
  })

  it('goes avatar, name, bio, banner, review, outlining each slot in turn', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    const seen: [string | undefined, string | undefined][] = []
    for (let index = 0; index < 5; index++) {
      seen.push([profileStep(), activeSlot()])
      if (profileStep() !== 'review') await click('first-sign-in-next')
    }

    expect(seen).toEqual([
      ['avatar', 'avatar'],
      ['displayName', 'name'],
      ['description', 'bio'],
      ['banner', 'banner'],
      ['review', undefined],
    ])
    expect(byTestId('first-sign-in-save')).not.toBeNull()
    expect(byTestId('first-sign-in-skip')).not.toBeNull()
  })

  it('shows the name and bio on the card as they are typed', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    expect(card().textContent).toContain('Mari')

    await goToStep('description')
    await typeInto('first-sign-in-bio', 'Likes boats')

    expect(card().textContent).toContain('Likes boats')
    expect(card().textContent).toContain('Mari')
  })

  it('goes back a step with Back and keeps what was entered', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await click('first-sign-in-next')

    await click('first-sign-in-back')

    expect(profileStep()).toBe('displayName')
    expect(required<HTMLInputElement>('first-sign-in-display-name').value).toBe(
      'Mari',
    )
  })

  it('leaves a skipped step out of the save', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await click('first-sign-in-step-skip')
    expect(profileStep()).toBe('description')
    expect(card().textContent).not.toContain('Mari')
    await typeInto('first-sign-in-bio', 'Likes boats')

    await saveFlow()

    await vi.waitFor(() =>
      expect(mocks.api.updateProfile).toHaveBeenCalledOnce(),
    )
    expect(mocks.api.updateProfile.mock.calls[0]?.[0]).toStrictEqual({
      description: 'Likes boats',
    })
    await vi.waitFor(() =>
      expect(mocks.api.dismissFirstSignIn).toHaveBeenCalledOnce(),
    )
  })

  it('records the dismissal once when Skip is pressed on the review', async () => {
    await openAt(['email'], 'first-sign-in-profile')
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')

    await skipFlow()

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
    await goToStep('displayName')
    await typeInto('first-sign-in-display-name', 'Mari')
    await saveFlow()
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
