// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AtUri,
  CommunityContentMutationOutput,
  CommunityModerationState,
  RetractCommunityContentLabelInput,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import { XrpcError } from '$lib/api/coves/xrpc'
import en from '$lib/app/state/i18n/en.json'
import type { CommunityActionSubject } from './community-action'
import type { CommunityActionRequest } from './moderation.svelte'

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
// The real community submissions run against this fake API, so the dialog's
// dispatch is observed at the procedure it calls.
const api = vi.hoisted(() => ({
  getCommunityState: vi.fn(),
  retractCommunityContentLabel:
    vi.fn<
      (
        input: RetractCommunityContentLabelInput,
      ) => Promise<CommunityContentMutationOutput>
    >(),
  removeComment: vi.fn(),
  removePost: vi.fn(),
  restoreComment: vi.fn(),
  restorePost: vi.fn(),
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

type Item = { uri: AtUri; label: string }

const COMMENT_URI =
  'at://did:plc:commentauthor/social.coves.community.comment/blocked' as AtUri
const POST_URI =
  'at://did:plc:postauthor/social.coves.community.post/marked' as AtUri
// As from a blocked queue entry with no comment view: only kind and URI.
const commentSubject: CommunityActionSubject = {
  kind: 'comment',
  uri: COMMENT_URI,
}
const postSubject: CommunityActionSubject = { kind: 'post', uri: POST_URI }
const communityState: CommunityModerationState = {
  community: 'did:plc:community' as DID,
  subject: COMMENT_URI,
  kind: 'comment',
  version: 4,
  comment: { removed: false },
}
const retracted: CommunityContentMutationOutput = {
  uri: 'at://did:plc:community/social.coves.community.contentLabel/l1' as AtUri,
  version: 5,
  actionId: 'action-9',
  alreadyApplied: false,
}
const refreshedItem: Item = { uri: COMMENT_URI, label: 'refreshed' }
const refresh = vi.fn(async (_subject: CommunityActionSubject) => refreshedItem)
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
  for (const procedure of Object.values(api)) procedure.mockReset()
  api.getCommunityState.mockResolvedValue(communityState)
  api.retractCommunityContentLabel.mockResolvedValue(retracted)
  toast.mockReset()
  refresh.mockReset().mockResolvedValue(refreshedItem)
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

async function openRetractLabel(subject: CommunityActionSubject) {
  const Modal = (await import('./AdminActionModal.svelte')).default
  const props: { open: boolean } & CommunityActionRequest<Item> = {
    open: true,
    authority: 'community',
    mode: 'retract-label',
    subject,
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

function button(dialog: HTMLElement, text: string) {
  return [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === text,
  )
}

// The dialog's one action button: neither Cancel nor Retry.
function confirmButton(dialog: HTMLElement) {
  const others = new Set(['Cancel', 'Retry', ''])
  const found = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => !others.has(element.textContent?.trim() ?? ''),
  )
  expect(found, 'Expected a Confirm button').toBeDefined()
  return found as HTMLButtonElement
}

function alertText(dialog: HTMLElement) {
  return dialog.querySelector('[role="alert"]')?.textContent?.trim()
}

function expectNoRemovalOrRestore() {
  expect(api.removeComment).not.toHaveBeenCalled()
  expect(api.removePost).not.toHaveBeenCalled()
  expect(api.restoreComment).not.toHaveBeenCalled()
  expect(api.restorePost).not.toHaveBeenCalled()
}

function retractedSubjects() {
  return api.retractCommunityContentLabel.mock.calls.map(
    ([input]) => input.subject,
  )
}

describe('AdminActionModal community retract-label mode', () => {
  it('B6: a comment subject shows the retract-label title, the comment scope line and Confirm', async () => {
    const dialog = await openRetractLabel(commentSubject)

    expect(dialog.getAttribute('aria-label')).toBe(
      english('moderation.communityAction.retractLabel.title'),
    )
    expect(dialog.textContent).toContain(
      english('moderation.communityAction.retractLabel.scope.comment'),
    )
    expect(
      button(dialog, english('moderation.communityAction.retractLabel.confirm'))
        ?.disabled,
    ).toBe(false)
  })

  it('B6: a post subject shows the post scope line', async () => {
    const dialog = await openRetractLabel(postSubject)

    expect(dialog.textContent).toContain(
      english('moderation.communityAction.retractLabel.scope.post'),
    )
  })

  it('B6: Confirm dispatches retractCommunityContentLabel for the subject URI and settles Applied', async () => {
    const dialog = await openRetractLabel(commentSubject)

    confirmButton(dialog).click()

    await vi.waitFor(() => {
      client.flushSync()
      expect(retractedSubjects()).toEqual([COMMENT_URI])
    })
    await vi.waitFor(() => {
      client.flushSync()
      expect(onSettled).toHaveBeenCalledWith({
        code: 'Applied',
        item: { uri: COMMENT_URI, label: 'refreshed' },
        result: {
          uri: 'at://did:plc:community/social.coves.community.contentLabel/l1',
          version: 5,
          actionId: 'action-9',
          alreadyApplied: false,
        },
      })
    })
    expectNoRemovalOrRestore()
    expect(dialog.isConnected).toBe(false)
  })

  it('B6: Retry after a Temporary answer dispatches the retraction again', async () => {
    api.retractCommunityContentLabel.mockRejectedValueOnce(
      new XrpcError(503, 'ModerationUnavailable', 'try later'),
    )
    const dialog = await openRetractLabel(commentSubject)

    confirmButton(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(retractedSubjects()).toEqual([COMMENT_URI])
    })
    await vi.waitFor(() => {
      client.flushSync()
      expect(button(dialog, 'Retry')).toBeDefined()
    })

    button(dialog, 'Retry')?.click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(retractedSubjects()).toEqual([COMMENT_URI, COMMENT_URI])
    })
    expectNoRemovalOrRestore()
  })

  it('B6: Retry after a failed state read reads the state, then dispatches the retraction', async () => {
    api.getCommunityState.mockRejectedValueOnce(
      new XrpcError(500, 'InternalServerError', 'read failed'),
    )
    const dialog = await openRetractLabel(commentSubject)

    confirmButton(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(api.getCommunityState).toHaveBeenCalledTimes(1)
      expect(button(dialog, 'Retry')).toBeDefined()
    })
    expect(api.retractCommunityContentLabel).not.toHaveBeenCalled()

    button(dialog, 'Retry')?.click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(retractedSubjects()).toEqual([COMMENT_URI])
    })
    expect(api.getCommunityState).toHaveBeenCalledTimes(2)
    expectNoRemovalOrRestore()
  })

  it('B6: StateConflict shows the state-conflict message and the next Confirm dispatches the retraction again', async () => {
    api.retractCommunityContentLabel.mockRejectedValueOnce(
      new XrpcError(409, 'StateConflict', 'state changed'),
    )
    const dialog = await openRetractLabel(commentSubject)

    confirmButton(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(retractedSubjects()).toEqual([COMMENT_URI])
      expect(alertText(dialog)).toBe(
        english('moderation.adminAction.errors.stateConflict'),
      )
    })

    confirmButton(dialog).click()
    await vi.waitFor(() => {
      client.flushSync()
      expect(retractedSubjects()).toEqual([COMMENT_URI, COMMENT_URI])
    })
    expectNoRemovalOrRestore()
  })

  it.each([
    {
      label: 'RateLimitExceeded',
      subject: commentSubject,
      error: new XrpcError(429, 'RateLimitExceeded', 'x'),
      key: 'error.rate_limit_error',
    },
    {
      label: 'Forbidden',
      subject: commentSubject,
      error: new XrpcError(403, 'Forbidden', 'x'),
      key: 'moderation.communityAction.errors.permissionLost',
    },
    {
      label: 'PostNotFound on a post',
      subject: postSubject,
      error: new XrpcError(404, 'PostNotFound', 'x'),
      key: 'moderation.communityAction.errors.subjectGone.post',
    },
    {
      label: 'CommentNotFound',
      subject: commentSubject,
      error: new XrpcError(404, 'CommentNotFound', 'x'),
      key: 'moderation.communityAction.errors.subjectGone.comment',
    },
    {
      label: 'UnsupportedLabel',
      subject: commentSubject,
      error: new XrpcError(400, 'UnsupportedLabel', 'x'),
      key: 'moderation.adminAction.errors.actionFailed',
    },
    {
      label: 'InvalidRequest',
      subject: commentSubject,
      error: new XrpcError(400, 'InvalidRequest', 'x'),
      key: 'moderation.adminAction.errors.actionFailed',
    },
    {
      label: 'IdempotencyConflict',
      subject: commentSubject,
      error: new XrpcError(409, 'IdempotencyConflict', 'x'),
      key: 'moderation.communityAction.errors.idempotencyConflict',
    },
    {
      label: '401 AuthRequired without the session banner',
      subject: commentSubject,
      error: new XrpcError(401, 'AuthRequired', 'x'),
      key: 'toast.sessionExpired',
    },
  ])(
    'B6: a $label answer to the retraction shows $key',
    async ({ subject, error, key }) => {
      api.retractCommunityContentLabel.mockRejectedValueOnce(error)
      const dialog = await openRetractLabel(subject)

      confirmButton(dialog).click()

      await vi.waitFor(() => {
        client.flushSync()
        expect(retractedSubjects()).toEqual([subject.uri])
        expect(alertText(dialog)).toBe(english(key))
      })
      expect(onSettled).not.toHaveBeenCalled()
    },
  )
})
