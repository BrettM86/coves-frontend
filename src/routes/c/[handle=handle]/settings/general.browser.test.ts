// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import { invalidateAll } from '$app/navigation'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  CommunityModerationToken,
  CommunityViewDetailed,
  UpdateCommunityInput,
} from '$lib/api/coves/types'
import { XrpcError } from '$lib/api/coves/xrpc'
import { feeds } from '$lib/feature/feeds/feed.svelte'
import {
  COMMUNITY_DID,
  buttonIn,
  collapsed,
  community,
  installInstantAnimations,
  stubObservers,
} from './bans/bans.test-helpers'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => ({
  page: {
    state: {},
    url: new URL('http://localhost/c/c-modarea.coves.social/settings'),
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
const api = vi.hoisted(() => ({
  updateCommunity: vi.fn<CovesClient['updateCommunity']>(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    current: {
      type: 'authenticated',
      did: 'did:plc:viewer',
      handle: 'viewer.test',
      jwt: 'authenticated',
    },
    isAuthenticated: true,
    meta: { profile: 'viewer' },
    sessionExpired: false,
    isMod: () => false,
  },
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
const log = vi.hoisted(() => ({
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
}))
vi.mock('$lib/app/util/log', () => ({ log }))
async function svelteClientEntry(subpath: string): Promise<unknown> {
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
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

import GeneralPage from './+page.svelte'

installInstantAnimations()

const COMMUNITY_FEED_ROUTE = '/c/[handle=handle]'
const AVATAR_CID = 'bafkreigeneralavatarcid'
const BANNER_CID = 'bafkreigeneralbannercid'
const AVATAR_URL = `https://coves.social/img/avatar/plain/${COMMUNITY_DID}/${AVATAR_CID}`
const BANNER_URL = `https://coves.social/img/banner/plain/${COMMUNITY_DID}/${BANNER_CID}`
const DISPLAY_NAME = 'Mod Area'
const DESCRIPTION = 'Where moderators meet.'
const SAVED = 'Community settings saved.'
const NO_LONGER = "You can no longer edit this community's settings."
const NOT_SAVED = 'The settings could not be saved. Try again.'
const LOG_MESSAGE = '[community] settings update failed'
const RELOAD_LOG_MESSAGE = '[community] settings reload failed'
const WARNINGS_CANNOT_CLEAR =
  'Content warnings cannot all be cleared yet. Keep at least one selected.'

type Viewer = {
  role?: 'owner' | 'moderator'
  communityModeration: CommunityModerationToken[]
}

const OWNER: Viewer = {
  role: 'owner',
  communityModeration: [
    'ban-account',
    'unban-account',
    'grant-role',
    'remove-role',
  ],
}
const ADMIN_WITHOUT_ROLE: Viewer = {
  communityModeration: ['ban-account', 'unban-account', 'grant-role'],
}

const settingsCommunity: CommunityViewDetailed = {
  ...community,
  displayName: DISPLAY_NAME,
  description: DESCRIPTION,
  visibility: 'unlisted',
  contentWarnings: ['nsfw', 'spoilers'],
  allowExternalDiscovery: true,
  avatar: AVATAR_URL,
  banner: BANNER_URL,
  moderationType: 'open',
}

function pageData(viewer: Viewer): unknown {
  return {
    sessionExpired: false,
    sessionGeneration: undefined,
    lang: 'en',
    session: null,
    authError: null,
    community: { ...settingsCommunity, viewer },
    tabs: [
      {
        href: '/c/c-modarea.coves.social/settings',
        labelKey: 'routes.community.settings.general',
      },
      {
        href: '/c/c-modarea.coves.social/settings/bans',
        labelKey: 'routes.community.settings.bans',
      },
      {
        href: '/c/c-modarea.coves.social/settings/team',
        labelKey: 'routes.community.settings.team',
      },
    ],
    modlogHref: '/modlog?community=c-modarea.coves.social',
  }
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  stubObservers()
  api.updateCommunity.mockReset()
  api.updateCommunity.mockResolvedValue({
    uri: `at://${COMMUNITY_DID}/social.coves.community.profile/self`,
    cid: 'bafyupdated',
  } as Awaited<ReturnType<CovesClient['updateCommunity']>>)
  toast.mockReset()
  for (const spy of Object.values(log)) spy.mockReset()
  vi.mocked(invalidateAll).mockClear()
  feeds.clear()
  // jsdom has no object URLs; an image preview may ask for one.
  Object.assign(URL, {
    createObjectURL: () => 'blob:general-settings-preview',
    revokeObjectURL: () => {},
  })
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  feeds.clear()
  vi.unstubAllGlobals()
})

async function mountPage(viewer: Viewer = OWNER): Promise<void> {
  mounted = client.mount(GeneralPage, {
    target,
    props: { data: pageData(viewer) } as unknown as ComponentProps<
      typeof GeneralPage
    >,
  })
  await client.tick()
  client.flushSync()
}

function flush(): void {
  client.flushSync()
}

/** The label's own text, without the control it wraps or hidden parts. */
function labelText(label: HTMLLabelElement): string {
  const clone = label.cloneNode(true) as HTMLElement
  for (const inner of clone.querySelectorAll(
    'input, select, textarea, option, [aria-hidden="true"]',
  )) {
    inner.remove()
  }
  return collapsed(clone)
}

function labelled<T extends HTMLElement>(
  selector: string,
  text: string,
): T | undefined {
  return [...target.querySelectorAll<T>(selector)].find((element) => {
    if (element.getAttribute('aria-label') === text) return true
    const labelledBy = element.getAttribute('aria-labelledby')
    if (
      labelledBy &&
      labelledBy
        .split(/\s+/)
        .some((id) => collapsed(document.getElementById(id)) === text)
    ) {
      return true
    }
    const labels =
      'labels' in element
        ? [...((element as unknown as HTMLInputElement).labels ?? [])]
        : []
    return labels.some((label) => labelText(label).startsWith(text))
  })
}

function required<T>(element: T | undefined, name: string): T {
  expect(element, name).toBeDefined()
  if (!element) throw new Error(`${name} not found`)
  return element
}

function textField(label: string): HTMLInputElement {
  return required(
    labelled<HTMLInputElement>('input:not([type])', label) ??
      labelled<HTMLInputElement>('input[type="text"]', label),
    `text field "${label}"`,
  )
}

function descriptionField(): HTMLTextAreaElement {
  return required(
    labelled<HTMLTextAreaElement>('textarea', 'Description'),
    'description field',
  )
}

function visibilityField(): HTMLSelectElement {
  return required(
    labelled<HTMLSelectElement>('select', 'Visibility'),
    'visibility select',
  )
}

function checkbox(label: string): HTMLInputElement {
  return required(
    labelled<HTMLInputElement>('input[type="checkbox"]', label),
    `checkbox "${label}"`,
  )
}

function fileInput(label: string): HTMLInputElement {
  return required(
    labelled<HTMLInputElement>('input[type="file"]', label),
    `file input "${label}"`,
  )
}

function saveButton(): HTMLElement {
  return required(buttonIn(target, 'Save'), 'Save button')
}

function isDisabled(element: HTMLElement): boolean {
  return (
    element.hasAttribute('disabled') ||
    element.getAttribute('aria-disabled') === 'true'
  )
}

function type(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flush()
}

function choose(select: HTMLSelectElement, value: string): void {
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  flush()
}

function pick(input: HTMLInputElement, file: File): void {
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  flush()
}

async function save(): Promise<void> {
  saveButton().click()
  await client.tick()
  flush()
}

async function sentRequest(): Promise<UpdateCommunityInput> {
  await vi.waitFor(() => {
    flush()
    expect(api.updateCommunity).toHaveBeenCalled()
  })
  const request = api.updateCommunity.mock.lastCall?.[0]
  if (!request) throw new Error('no updateCommunity request')
  return request
}

async function waitForText(text: string): Promise<void> {
  await vi.waitFor(() => {
    flush()
    expect(collapsed(target)).toContain(text)
  })
}

/** Lets any pending encode/submit work run, then flushes. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    flush()
  }
}

function imageSources(): string[] {
  return [...target.querySelectorAll('img')].flatMap((image) => [
    image.getAttribute('src') ?? '',
    image.getAttribute('srcset') ?? '',
  ])
}

function logCalls(): unknown[][] {
  return [...log.error.mock.calls, ...log.warn.mock.calls]
}

describe('General settings page', () => {
  it.each([
    ['owner', OWNER],
    ['admin without a role', ADMIN_WITHOUT_ROLE],
  ])('B3: prefills the form for the %s', async (_name, viewer) => {
    await mountPage(viewer)

    expect(textField('Display name').value).toBe(DISPLAY_NAME)
    expect(descriptionField().value).toBe(DESCRIPTION)
    expect(visibilityField().value).toBe('unlisted')
    expect(checkbox('NSFW').checked).toBe(true)
    expect(checkbox('Violence').checked).toBe(false)
    expect(checkbox('Spoilers').checked).toBe(true)
    expect(
      checkbox('Allow other instances to discover this community').checked,
    ).toBe(true)
    expect(imageSources().some((source) => source.includes(AVATAR_CID))).toBe(
      true,
    )
    expect(imageSources().some((source) => source.includes(BANNER_CID))).toBe(
      true,
    )

    expect(collapsed(target).toLowerCase()).not.toContain('moderation type')
    const moderationValues = new Set([
      'open',
      'moderator',
      'sortition',
      'restricted',
      'approval',
    ])
    const offered = [
      ...target.querySelectorAll<HTMLInputElement | HTMLOptionElement>(
        'option, input',
      ),
    ].filter(
      (element) =>
        moderationValues.has(element.value.toLowerCase()) ||
        (element instanceof HTMLOptionElement &&
          moderationValues.has(collapsed(element).toLowerCase())),
    )
    expect(offered).toEqual([])
  })

  it('B4: sends only the changed fields, then confirms, reloads and drops the cached feed', async () => {
    feeds.set(COMMUNITY_FEED_ROUTE, {} as never)
    await mountPage()

    type(textField('Display name'), 'Renamed Area')
    choose(visibilityField(), 'private')
    await save()

    expect(await sentRequest()).toStrictEqual({
      communityDid: COMMUNITY_DID,
      displayName: 'Renamed Area',
      visibility: 'private',
    })
    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'success', content: SAVED }),
      )
      expect(invalidateAll).toHaveBeenCalled()
      expect(feeds.has(COMMUNITY_FEED_ROUTE)).toBe(false)
    })

    // The form does not refill, so the saved values become the new baseline.
    flush()
    expect(isDisabled(saveButton())).toBe(true)

    type(textField('Display name'), DISPLAY_NAME)
    expect(isDisabled(saveButton())).toBe(false)
    await save()

    await vi.waitFor(() => {
      flush()
      expect(api.updateCommunity).toHaveBeenCalledTimes(2)
    })
    expect(api.updateCommunity.mock.lastCall?.[0]).toStrictEqual({
      communityDid: COMMUNITY_DID,
      displayName: DISPLAY_NAME,
    })
  })

  it.each([
    ['Avatar', { avatarBlob: 'AQID', avatarMimeType: 'image/png' }],
    ['Banner', { bannerBlob: 'AQID', bannerMimeType: 'image/png' }],
  ])('B5: a picked %s goes into the request', async (label, fields) => {
    await mountPage()

    pick(
      fileInput(label),
      new File([new Uint8Array([1, 2, 3])], 'picked.png', {
        type: 'image/png',
      }),
    )
    await save()

    expect(await sentRequest()).toStrictEqual({
      communityDid: COMMUNITY_DID,
      ...fields,
    })

    // A saved image is cleared from the form so the next save does not resend it.
    await vi.waitFor(() => {
      flush()
      expect(invalidateAll).toHaveBeenCalled()
    })
    flush()
    expect(isDisabled(saveButton())).toBe(true)
  })

  it('B6: a GIF avatar shows the type rule and sends nothing', async () => {
    await mountPage()

    pick(
      fileInput('Avatar'),
      new File([new Uint8Array([1, 2, 3])], 'picked.gif', {
        type: 'image/gif',
      }),
    )
    await waitForText('Images must be PNG, JPEG or WebP.')
    const button = saveButton()
    if (!isDisabled(button)) await save()
    await settle()

    expect(api.updateCommunity).not.toHaveBeenCalled()
  })

  it('B6: an over-size banner shows the size rule and sends nothing', async () => {
    await mountPage()

    pick(
      fileInput('Banner'),
      new File([new Uint8Array(2_000_001)], 'picked.png', {
        type: 'image/png',
      }),
    )
    await waitForText('The banner must be 2 MB or smaller.')
    const button = saveButton()
    if (!isDisabled(button)) await save()
    await settle()

    expect(api.updateCommunity).not.toHaveBeenCalled()
  })

  it('B7: a display name of 129 graphemes disables Save and shows the count', async () => {
    await mountPage()

    type(textField('Display name'), 'a'.repeat(129))

    expect(collapsed(target)).toContain('Display name is too long (129/128).')
    expect(isDisabled(saveButton())).toBe(true)
  })

  it('B7: a display name of exactly 128 multi-code-unit graphemes is accepted', async () => {
    await mountPage()

    type(textField('Display name'), 'é'.repeat(128))

    expect(collapsed(target)).not.toContain('Display name is too long')
    expect(isDisabled(saveButton())).toBe(false)
  })

  it('B7: a description of 1001 graphemes disables Save and shows the count', async () => {
    await mountPage()

    type(descriptionField(), 'a'.repeat(1001))

    expect(collapsed(target)).toContain('Description is too long (1001/1000).')
    expect(isDisabled(saveButton())).toBe(true)
  })

  it('B7: a description of exactly 1000 multi-code-unit graphemes is accepted', async () => {
    await mountPage()

    type(descriptionField(), 'é'.repeat(1000))

    expect(collapsed(target)).not.toContain('Description is too long')
    expect(isDisabled(saveButton())).toBe(false)
  })

  it('B8: toggled content warnings send exactly the selected set', async () => {
    await mountPage()

    checkbox('NSFW').click()
    flush()
    checkbox('Violence').click()
    flush()
    await save()

    const request = await sentRequest()
    expect([...(request.contentWarnings ?? [])].sort()).toEqual([
      'spoilers',
      'violence',
    ])
  })

  it.each([['Forbidden'], ['NotAuthorized']])(
    'B9: a %s refusal says editing is no longer allowed and reloads',
    async (errorName) => {
      api.updateCommunity.mockRejectedValue(
        new XrpcError(403, errorName, 'not allowed'),
      )
      await mountPage()

      type(textField('Display name'), 'Renamed Area')
      await save()

      await waitForText(NO_LONGER)
      expect(invalidateAll).toHaveBeenCalled()
    },
  )

  it.each([
    [
      'InternalServerError',
      new XrpcError(500, 'InternalServerError', 'secret detail'),
    ],
    ['TypeError', new TypeError('Failed to fetch')],
  ])(
    'B9: a %s failure shows the generic message, keeps the input and logs only the error name',
    async (errorName, failure) => {
      api.updateCommunity.mockRejectedValue(failure)
      await mountPage()

      type(textField('Display name'), 'Renamed Area')
      await save()

      await waitForText(NOT_SAVED)
      expect(textField('Display name').value).toBe('Renamed Area')
      expect(invalidateAll).not.toHaveBeenCalled()
      const calls = logCalls()
      expect(calls.length).toBeGreaterThan(0)
      for (const call of calls) {
        expect(call).toStrictEqual([LOG_MESSAGE, errorName])
      }
    },
  )

  it.each([
    ['Avatar', 'The avatar must be 1 MB or smaller.'],
    ['Banner', 'The banner must be 2 MB or smaller.'],
  ])(
    'a 413 from the proxy for a picked %s shows the size rule and drops the image',
    async (label, sizeRule) => {
      // The proxy's body limit answers with a plain-text 413, which the XRPC
      // client turns into an UnknownError carrying the status.
      api.updateCommunity.mockRejectedValue(
        new XrpcError(
          413,
          'UnknownError',
          'XRPC request failed with status 413',
        ),
      )
      await mountPage()

      pick(
        fileInput(label),
        new File([new Uint8Array([1, 2, 3])], 'picked.png', {
          type: 'image/png',
        }),
      )
      await save()

      await waitForText(sizeRule)
      expect(collapsed(target)).not.toContain(NOT_SAVED)
      expect(isDisabled(saveButton())).toBe(true)
    },
  )

  it('B10: Save is disabled until something changes, and again once it is changed back', async () => {
    await mountPage()

    expect(isDisabled(saveButton())).toBe(true)

    type(textField('Display name'), 'Renamed Area')
    expect(isDisabled(saveButton())).toBe(false)

    type(textField('Display name'), DISPLAY_NAME)
    expect(isDisabled(saveButton())).toBe(true)
  })

  it('clearing every content warning blocks Save with a message and sends nothing', async () => {
    await mountPage()

    checkbox('NSFW').click()
    flush()
    checkbox('Spoilers').click()
    flush()

    expect(collapsed(target)).toContain(WARNINGS_CANNOT_CLEAR)
    expect(isDisabled(saveButton())).toBe(true)
    saveButton().closest('form')?.requestSubmit()
    await settle()
    expect(api.updateCommunity).not.toHaveBeenCalled()
  })

  it('a rejected avatar is not kept, so other edits can still be saved', async () => {
    await mountPage()

    type(textField('Display name'), 'Renamed Area')
    pick(
      fileInput('Avatar'),
      new File([new Uint8Array([1, 2, 3])], 'picked.gif', {
        type: 'image/gif',
      }),
    )
    await waitForText('Images must be PNG, JPEG or WebP.')
    expect(isDisabled(saveButton())).toBe(false)
    await save()

    expect(await sentRequest()).toStrictEqual({
      communityDid: COMMUNITY_DID,
      displayName: 'Renamed Area',
    })
  })

  it('a Forbidden refusal raises an error toast before reloading', async () => {
    api.updateCommunity.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not allowed'),
    )
    await mountPage()

    type(textField('Display name'), 'Renamed Area')
    await save()

    await waitForText(NO_LONGER)
    expect(invalidateAll).toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', content: NO_LONGER }),
    )
    const toastOrder = toast.mock.invocationCallOrder[0] ?? Infinity
    const reloadOrder =
      vi.mocked(invalidateAll).mock.invocationCallOrder[0] ?? -Infinity
    expect(toastOrder).toBeLessThan(reloadOrder)
  })

  it('a failed reload after a save keeps the success and logs only the error name', async () => {
    vi.mocked(invalidateAll).mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    )
    await mountPage()

    type(textField('Display name'), 'Renamed Area')
    await save()

    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'success', content: SAVED }),
      )
      expect(invalidateAll).toHaveBeenCalled()
    })
    await settle()
    expect(collapsed(target)).not.toContain(NOT_SAVED)
    expect(logCalls()).toStrictEqual([[RELOAD_LOG_MESSAGE, 'TypeError']])
  })

  it('a failed reload after a Forbidden refusal is handled and keeps the message', async () => {
    api.updateCommunity.mockRejectedValue(
      new XrpcError(403, 'Forbidden', 'not allowed'),
    )
    vi.mocked(invalidateAll).mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    )
    await mountPage()

    type(textField('Display name'), 'Renamed Area')
    await save()

    await waitForText(NO_LONGER)
    await settle()
    expect(collapsed(target)).toContain(NO_LONGER)
    expect(logCalls()).toStrictEqual([[RELOAD_LOG_MESSAGE, 'TypeError']])
  })
})
