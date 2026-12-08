// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AtUri,
  CID,
  CommunityContentMutationOutput,
  CommunityModerationState,
  LabelCommunityContentInput,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import { XrpcError } from '$lib/api/coves/xrpc'
import en from '$lib/app/state/i18n/en.json'
import type { CommunityActionSubject } from './community-action'
import type { CommunityLabelRequest } from './moderation.svelte'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
const state = vi.hoisted(() => ({ openModals: [] as string[] }))
vi.mock('$app/state', () => ({
  page: { state, url: new URL('http://localhost/') },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  pushState: (_url: string, next: typeof state) => Object.assign(state, next),
  replaceState: (_url: string, next: typeof state) =>
    Object.assign(state, next),
}))
const profile = vi.hoisted(() => ({
  isAuthenticated: true,
  sessionExpired: false,
  meta: { profile: 'moderator' },
  current: {
    type: 'authenticated',
    did: 'did:plc:moderator',
    handle: 'moderator.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
// The real label submission runs against this fake API.
const api = vi.hoisted(() => ({
  getCommunityState: vi.fn(),
  labelCommunityContent:
    vi.fn<
      (
        input: LabelCommunityContentInput,
      ) => Promise<CommunityContentMutationOutput>
    >(),
}))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => api }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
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

type Item = { uri: AtUri; cid: CID; text: string }

const POST_URI =
  'at://did:plc:postauthor/social.coves.community.post/marked' as AtUri
const CID_1 = 'bafyreicid1' as CID
const CID_2 = 'bafyreicid2' as CID
const communityState: CommunityModerationState = {
  community: 'did:plc:community' as DID,
  subject: POST_URI,
  kind: 'post',
  version: 4,
  post: { status: 'active' },
}
const editedItem: Item = { uri: POST_URI, cid: CID_2, text: 'Edited body' }
const refresh = vi.fn(async (_subject: CommunityActionSubject) => editedItem)
const onRefreshed = vi.fn()
const onSettled = vi.fn()
let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.spyOn(window.history, 'back').mockImplementation(() => {})
  state.openModals = []
  profile.sessionExpired = false
  api.getCommunityState.mockReset().mockResolvedValue(communityState)
  api.labelCommunityContent.mockReset()
  toast.mockReset()
  refresh.mockReset().mockResolvedValue(editedItem)
  onRefreshed.mockReset()
  onSettled.mockReset()
  client = await import('svelte')
  const { shownModal } = await import('$lib/ui/kit/modal/modal')
  shownModal.set(undefined)
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// The English string for a key, read at test time; a missing key fails here.
function english(key: string): string {
  const value = key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        typeof node === 'object' && node !== null
          ? Reflect.get(node, part)
          : undefined,
      en,
    )
  expect(value, `Missing English translation for ${key}`).toEqual(
    expect.any(String),
  )
  return String(value)
}

async function openLabel() {
  const Modal = (await import('./AdminActionModal.svelte')).default
  const props: { open: boolean } & CommunityLabelRequest<Item> = {
    open: true,
    authority: 'community',
    mode: 'label',
    subject: { kind: 'post', uri: POST_URI, cid: CID_1 },
    subjectOf: (item) => ({ kind: 'post', uri: item.uri, cid: item.cid }),
    textOf: (item) => item.text,
    refresh,
    onRefreshed,
    onSettled,
  }
  mounted = client.mount(Modal, { target, props, intro: false })
  client.flushSync()
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
  expect(dialog).not.toBeNull()
  return dialog as HTMLElement
}

function confirmButton(dialog: HTMLElement) {
  const text = english('moderation.communityAction.label.confirm')
  const found = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === text,
  )
  expect(found, 'Expected a Confirm button').toBeDefined()
  return found as HTMLButtonElement
}

function alertText(dialog: HTMLElement) {
  return dialog.querySelector('[role="alert"]')?.textContent?.trim()
}

describe('CommunityAuthorityForm label review text', () => {
  it.each<{
    label: string
    error: unknown
    refreshError?: unknown
    message: string
  }>([
    {
      label: 'ContentChangedRefreshFailed',
      error: new XrpcError(409, 'ContentChanged', 'x'),
      refreshError: new XrpcError(503, 'ServiceUnavailable', 'x'),
      message:
        'moderation.communityAction.label.errors.contentChangedRefreshFailed',
    },
    {
      label: 'SubjectRemoved',
      error: new XrpcError(409, 'SubjectRemoved', 'x'),
      message: 'moderation.communityAction.label.errors.subjectRemoved',
    },
    {
      label: 'SubjectGone',
      error: new XrpcError(404, 'PostNotFound', 'x'),
      message: 'moderation.communityAction.errors.subjectGone.post',
    },
  ])(
    'a later Confirm ending in $label clears the edited text shown for review',
    async ({ error, refreshError, message }) => {
      api.labelCommunityContent
        .mockRejectedValueOnce(new XrpcError(409, 'ContentChanged', 'x'))
        .mockRejectedValueOnce(error)
      const dialog = await openLabel()

      confirmButton(dialog).click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(dialog.querySelector('blockquote')?.textContent?.trim()).toBe(
          'Edited body',
        )
      })

      if (refreshError) refresh.mockRejectedValueOnce(refreshError)
      confirmButton(dialog).click()
      await vi.waitFor(() => {
        client.flushSync()
        expect(alertText(dialog)).toBe(english(message))
      })

      expect(api.labelCommunityContent).toHaveBeenCalledTimes(2)
      expect(dialog.querySelector('blockquote')).toBeNull()
    },
  )
})
