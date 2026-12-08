// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ActorRoles,
  AtUri,
  CID,
  CommunityContentMutationOutput,
  CommunityModerationState,
  ModerationSubjectState,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import { XrpcError } from '$lib/api/coves/xrpc'
import { log } from '$lib/app/util/log'
import type { AuthorityChoiceRequest } from './moderation.svelte'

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
const apiMocks = vi.hoisted(() => ({
  getActorRoles: vi.fn(),
  getCommunityState: vi.fn(),
  getSubjectState: vi.fn(),
  removeComment: vi.fn(),
  restoreComment: vi.fn(),
  removePost: vi.fn(),
  removeContent: vi.fn(),
  restoreContent: vi.fn(),
}))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => apiMocks }))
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

type Kind = 'comment' | 'post'
type Item = { uri: AtUri; cid: CID }

const COMMUNITY = 'did:plc:community' as DID
const COMMENT_URI =
  'at://did:plc:commentauthor/social.coves.community.comment/target' as AtUri
const POST_URI =
  'at://did:plc:postauthor/social.coves.community.post/target' as AtUri
const ITEMS: Record<Kind, Item> = {
  comment: { uri: COMMENT_URI, cid: 'bafycomment' as CID },
  post: { uri: POST_URI, cid: 'bafypost' as CID },
}
const ROLES_IN_COMMUNITY: ActorRoles = {
  actor: 'did:plc:moderator' as DID,
  roles: [
    {
      community: 'did:plc:community' as DID,
      role: 'moderator',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
  ],
}
const ROLES_ELSEWHERE: ActorRoles = {
  actor: 'did:plc:moderator' as DID,
  roles: [
    {
      community: 'did:plc:othercommunity' as DID,
      role: 'owner',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
  ],
}

function adminState(uri: AtUri, cid: CID): ModerationSubjectState {
  return {
    subject: uri,
    version: 'v1',
    recordState: 'present',
    currentSubject: { uri, cid },
    moderation: { state: 'clear' },
  }
}
function adminRemovedState(uri: AtUri, cid: CID): ModerationSubjectState {
  return {
    ...adminState(uri, cid),
    moderation: { state: 'removed' },
    localRemoval: { serviceDid: 'did:web:coves.test' as DID, actionId: 'a1' },
  }
}
function communityState(
  uri: AtUri,
  kind: Kind,
  removed: boolean,
): CommunityModerationState {
  return kind === 'comment'
    ? {
        community: COMMUNITY,
        subject: uri,
        kind,
        version: 7,
        comment: { removed },
      }
    : {
        community: COMMUNITY,
        subject: uri,
        kind,
        version: 7,
        post: { status: removed ? 'removed' : 'active' },
      }
}
function communityResult(uri: AtUri): CommunityContentMutationOutput {
  return { uri, version: 8, actionId: 'action-1', alreadyApplied: false }
}

const adminRefresh = vi.fn()
const adminOnRefreshed = vi.fn()
const adminOnSettled = vi.fn()
const communityRefresh = vi.fn()
const communityOnRefreshed = vi.fn()
const communityOnSettled = vi.fn()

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
  apiMocks.getActorRoles.mockReset().mockResolvedValue(ROLES_IN_COMMUNITY)
  apiMocks.getSubjectState
    .mockReset()
    .mockImplementation(async ({ subject }: { subject: AtUri }) => ({
      state: adminState(
        subject,
        subject === POST_URI ? ITEMS.post.cid : ITEMS.comment.cid,
      ),
    }))
  apiMocks.removeContent
    .mockReset()
    .mockImplementation(async ({ subject }: { subject: { uri: AtUri } }) => ({
      outcome: 'applied',
      state: adminRemovedState(
        subject.uri,
        subject.uri === POST_URI ? ITEMS.post.cid : ITEMS.comment.cid,
      ),
    }))
  apiMocks.restoreContent.mockReset()
  apiMocks.getCommunityState
    .mockReset()
    .mockImplementation(async ({ subject }: { subject: AtUri }) =>
      communityState(subject, subject === POST_URI ? 'post' : 'comment', false),
    )
  apiMocks.removeComment
    .mockReset()
    .mockImplementation(async ({ subject }: { subject: AtUri }) =>
      communityResult(subject),
    )
  apiMocks.restoreComment
    .mockReset()
    .mockImplementation(async ({ subject }: { subject: AtUri }) =>
      communityResult(subject),
    )
  apiMocks.removePost
    .mockReset()
    .mockImplementation(async ({ subject }: { subject: AtUri }) =>
      communityResult(subject),
    )
  adminRefresh.mockReset()
  adminOnRefreshed.mockReset()
  adminOnSettled.mockReset()
  communityRefresh.mockReset()
  communityOnRefreshed.mockReset()
  communityOnSettled.mockReset()
  toast.mockReset()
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

function choiceRequest(
  mode: 'remove' | 'restore',
  kind: Kind,
  community: DID | undefined,
): AuthorityChoiceRequest<Item> {
  const item = ITEMS[kind]
  adminRefresh.mockResolvedValue(item)
  communityRefresh.mockResolvedValue(item)
  const admin: AuthorityChoiceRequest<Item>['admin'] =
    mode === 'remove'
      ? {
          mode: 'remove',
          subject: { kind, uri: item.uri, cid: item.cid },
          subjectOf: (next) => ({ kind, uri: next.uri, cid: next.cid }),
          refresh: adminRefresh,
          onRefreshed: adminOnRefreshed,
          onSettled: adminOnSettled,
        }
      : {
          mode: 'restore',
          subject: { kind, uri: item.uri },
          subjectOf: (next) => ({ kind, uri: next.uri }),
          refresh: adminRefresh,
          onRefreshed: adminOnRefreshed,
          onSettled: adminOnSettled,
        }
  return {
    authority: 'choice',
    ...(community ? { community } : {}),
    admin,
    communityAction: {
      authority: 'community',
      mode,
      subject: { kind, uri: item.uri },
      refresh: communityRefresh,
      onRefreshed: communityOnRefreshed,
      onSettled: communityOnSettled,
    },
  }
}

async function openChoice(
  mode: 'remove' | 'restore' = 'remove',
  kind: Kind = 'comment',
  community: DID | null = COMMUNITY,
) {
  const Modal = (await import('./AdminActionModal.svelte')).default
  const props: { open: boolean } & AuthorityChoiceRequest<Item> = {
    open: true,
    ...choiceRequest(mode, kind, community ?? undefined),
  }
  mounted = client.mount(Modal, { target, props, intro: false })
  client.flushSync()
  expect(dialog()).not.toBeNull()
}

// Re-queried each time: switching authority may replace the dialog's content.
function dialog() {
  return document.querySelector<HTMLElement>('[role="dialog"]') as HTMLElement
}

function textOf(element: Element | null | undefined) {
  return element?.textContent?.trim() ?? ''
}

function accessibleName(element: HTMLElement) {
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy) {
    return labelledBy
      .split(/\s+/)
      .map((id) => textOf(document.getElementById(id)))
      .join(' ')
  }
  if (element.hasAttribute('aria-label')) {
    return element.getAttribute('aria-label') ?? ''
  }
  if (element.tagName === 'FIELDSET') {
    return textOf(element.querySelector(':scope > legend'))
  }
  return ''
}

function actAsGroup(): HTMLElement {
  const group = [
    ...dialog().querySelectorAll<HTMLElement>('[role="radiogroup"], fieldset'),
  ].find((element) => accessibleName(element) === 'Act as')
  expect(group, 'Expected a radio group named Act as').toBeDefined()
  return group as HTMLElement
}

function radioLabel(radio: HTMLInputElement) {
  return [...(radio.labels ?? [])].map((label) => textOf(label)).join('')
}

function authorityRadio(name: 'Community' | 'Coves admin') {
  const radio = [
    ...actAsGroup().querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ].find((input) => radioLabel(input) === name)
  expect(radio, `Expected an Act as option labelled ${name}`).toBeDefined()
  return radio as HTMLInputElement
}

function checkedAuthority() {
  if (authorityRadio('Community').checked) return 'Community'
  if (authorityRadio('Coves admin').checked) return 'Coves admin'
  return undefined
}

async function settledAuthority() {
  await vi.waitFor(() => {
    client.flushSync()
    expect(checkedAuthority()).toBeDefined()
  })
  return checkedAuthority()
}

async function actAs(name: 'Community' | 'Coves admin') {
  await settledAuthority()
  authorityRadio(name).click()
  client.flushSync()
  expect(checkedAuthority()).toBe(name)
}

// The reason radios: every radio in the dialog outside the Act as group.
function reasonRadios() {
  const group = actAsGroup()
  return [
    ...dialog().querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ].filter((radio) => !group.contains(radio))
}

function chooseReason(value: string) {
  const radio = reasonRadios().find((input) => input.value === value)
  expect(radio, `Expected a reason radio with value ${value}`).toBeDefined()
  radio?.click()
  client.flushSync()
}

function button(text: string) {
  return [...dialog().querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => textOf(element) === text,
  )
}

function textareaLabels() {
  return [...dialog().querySelectorAll<HTMLTextAreaElement>('textarea')].map(
    (field) => [...(field.labels ?? [])].map((label) => textOf(label)).join(''),
  )
}

function deferred<T>() {
  let complete: ((value: T) => void) | undefined
  const promise = new Promise<T>((resolve) => {
    complete = resolve
  })
  return {
    promise,
    resolve(value: T) {
      complete?.(value)
    },
  }
}

describe('authority choice default', () => {
  it.each([
    {
      name: 'a role in the item community selects Community',
      setup: () => apiMocks.getActorRoles.mockResolvedValue(ROLES_IN_COMMUNITY),
      expected: 'Community',
    },
    {
      name: 'roles only in another community select Coves admin',
      setup: () => apiMocks.getActorRoles.mockResolvedValue(ROLES_ELSEWHERE),
      expected: 'Coves admin',
    },
    {
      name: 'a failed role lookup selects Coves admin',
      setup: () =>
        apiMocks.getActorRoles.mockRejectedValue(
          new XrpcError(503, 'InternalServerError', 'Unavailable'),
        ),
      expected: 'Coves admin',
    },
  ])('B3: $name', async ({ setup, expected }) => {
    setup()
    await openChoice('remove', 'comment', COMMUNITY)

    expect(await settledAuthority()).toBe(expected)
    expect(apiMocks.getActorRoles).toHaveBeenCalledWith({
      actor: 'did:plc:moderator',
    })
  })

  it('B3: a failed role lookup logs the error name, not the error object', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const error = new XrpcError(503, 'InternalServerError', 'server text')
    apiMocks.getActorRoles.mockRejectedValue(error)
    await openChoice('remove', 'comment', COMMUNITY)

    expect(await settledAuthority()).toBe('Coves admin')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]).toEqual([
      '[AuthorityChoiceModal] Role lookup failed',
      'InternalServerError',
    ])
    expect(warn.mock.calls[0]).not.toContain(error)
  })

  it('B3: a request without a community selects Coves admin without a role lookup', async () => {
    await openChoice('remove', 'comment', null)

    expect(await settledAuthority()).toBe('Coves admin')
    expect(apiMocks.getActorRoles).not.toHaveBeenCalled()
  })
})

describe('authority choice switching', () => {
  it('B4: Community shows the community codes and the author message, not the private note', async () => {
    await openChoice()
    await actAs('Community')

    expect(
      reasonRadios().map((radio) => [radio.value, radioLabel(radio)]),
    ).toEqual(
      expect.arrayContaining([
        ['spam', 'Spam'],
        ['off-topic', 'Off topic'],
      ]),
    )
    expect(textareaLabels()).toEqual(['Message to the author (optional)'])
    expect(dialog().textContent).not.toContain('Private note (optional)')
  })

  it('B4: Coves admin shows the admin reasons and the private note, not the author message', async () => {
    await openChoice()
    await actAs('Coves admin')

    expect(
      reasonRadios().map((radio) => [radio.value, radioLabel(radio)]),
    ).toEqual(
      expect.arrayContaining([
        ['social.coves.moderation.defs#reasonSpam', 'Spam'],
        ['social.coves.moderation.defs#reasonHarassment', 'Harassment'],
      ]),
    )
    expect(textareaLabels()).toEqual(['Private note (optional)'])
    expect(dialog().textContent).not.toContain(
      'Message to the author (optional)',
    )
  })

  it('B4: switching authority and back clears the chosen reason', async () => {
    await openChoice()
    await actAs('Community')
    chooseReason('spam')
    expect(button('Remove')?.disabled).toBe(false)

    await actAs('Coves admin')
    expect(reasonRadios().filter((radio) => radio.checked)).toEqual([])
    await actAs('Community')

    expect(reasonRadios().filter((radio) => radio.checked)).toEqual([])
    expect(button('Remove')?.disabled).toBe(true)
  })
})

describe('authority choice routing', () => {
  it.each([
    {
      name: 'comment remove as Community',
      mode: 'remove' as const,
      kind: 'comment' as const,
      authority: 'Community' as const,
      reason: 'spam',
      confirm: 'Remove',
      reached: {
        getCommunityState: { subject: COMMENT_URI },
        removeComment: expect.objectContaining({ subject: COMMENT_URI }),
      },
      untouched: ['getSubjectState', 'removeContent'] as const,
    },
    {
      name: 'comment remove as Coves admin',
      mode: 'remove' as const,
      kind: 'comment' as const,
      authority: 'Coves admin' as const,
      reason: 'social.coves.moderation.defs#reasonSpam',
      confirm: 'Remove',
      reached: {
        getSubjectState: { subject: COMMENT_URI },
        removeContent: expect.objectContaining({
          subject: expect.objectContaining({ uri: COMMENT_URI }),
        }),
      },
      untouched: ['getCommunityState', 'removeComment'] as const,
    },
    {
      name: 'comment restore as Community',
      mode: 'restore' as const,
      kind: 'comment' as const,
      authority: 'Community' as const,
      reason: undefined,
      confirm: 'Restore',
      reached: {
        getCommunityState: { subject: COMMENT_URI },
        restoreComment: expect.objectContaining({ subject: COMMENT_URI }),
      },
      untouched: ['getSubjectState', 'restoreContent'] as const,
    },
    {
      name: 'comment restore as Coves admin',
      mode: 'restore' as const,
      kind: 'comment' as const,
      authority: 'Coves admin' as const,
      reason: 'social.coves.moderation.defs#reasonSpam',
      confirm: 'Restore',
      reached: {
        getSubjectState: { subject: COMMENT_URI },
        // The comment's removal, from its state read.
        restoreContent: expect.objectContaining({ actionId: 'a1' }),
      },
      untouched: ['getCommunityState', 'restoreComment'] as const,
    },
    {
      name: 'post remove as Community',
      mode: 'remove' as const,
      kind: 'post' as const,
      authority: 'Community' as const,
      reason: 'spam',
      confirm: 'Remove',
      reached: {
        getCommunityState: { subject: POST_URI },
        removePost: expect.objectContaining({ subject: POST_URI }),
      },
      untouched: ['getSubjectState', 'removeContent'] as const,
    },
    {
      name: 'post remove as Coves admin',
      mode: 'remove' as const,
      kind: 'post' as const,
      authority: 'Coves admin' as const,
      reason: 'social.coves.moderation.defs#reasonSpam',
      confirm: 'Remove',
      reached: {
        getSubjectState: { subject: POST_URI },
        removeContent: expect.objectContaining({
          subject: expect.objectContaining({ uri: POST_URI }),
        }),
      },
      untouched: ['getCommunityState', 'removePost'] as const,
    },
  ])(
    'B5: $name reaches only that authority',
    async ({ mode, kind, authority, reason, confirm, reached, untouched }) => {
      if (mode === 'restore') {
        apiMocks.getSubjectState.mockResolvedValue({
          state: adminRemovedState(ITEMS[kind].uri, ITEMS[kind].cid),
        })
        apiMocks.restoreContent.mockResolvedValue({
          outcome: 'applied',
          state: adminState(ITEMS[kind].uri, ITEMS[kind].cid),
        })
        apiMocks.getCommunityState.mockResolvedValue(
          communityState(ITEMS[kind].uri, kind, true),
        )
      }
      await openChoice(mode, kind)
      await actAs(authority)
      if (reason) chooseReason(reason)
      button(confirm)?.click()

      const settled =
        authority === 'Community' ? communityOnSettled : adminOnSettled
      await vi.waitFor(() => {
        client.flushSync()
        expect(settled).toHaveBeenCalled()
      })
      for (const [procedure, argument] of Object.entries(reached)) {
        expect(
          apiMocks[procedure as keyof typeof apiMocks],
          procedure,
        ).toHaveBeenCalledWith(argument)
      }
      for (const procedure of untouched) {
        expect(apiMocks[procedure], procedure).not.toHaveBeenCalled()
      }
    },
  )
})

describe('authority choice lock', () => {
  it.each([
    {
      name: 'a pending community removeComment',
      authority: 'Community' as const,
      reason: 'spam',
      setup: () =>
        apiMocks.removeComment.mockReturnValue(
          deferred<CommunityContentMutationOutput>().promise,
        ),
      reachedProcedure: 'removeComment' as const,
    },
    {
      name: 'a pending admin removeContent',
      authority: 'Coves admin' as const,
      reason: 'social.coves.moderation.defs#reasonSpam',
      setup: () =>
        apiMocks.removeContent.mockReturnValue(deferred<never>().promise),
      reachedProcedure: 'removeContent' as const,
    },
  ])(
    'B6: $name disables both Act as options',
    async ({ authority, reason, setup, reachedProcedure }) => {
      setup()
      await openChoice()
      await actAs(authority)
      chooseReason(reason)
      button('Remove')?.click()

      await vi.waitFor(() => {
        client.flushSync()
        expect(apiMocks[reachedProcedure]).toHaveBeenCalled()
      })
      client.flushSync()
      expect(authorityRadio('Community').disabled).toBe(true)
      expect(authorityRadio('Coves admin').disabled).toBe(true)
    },
  )

  it.each([
    {
      name: 'a failed community state read',
      authority: 'Community' as const,
      reason: 'spam',
      setup: () =>
        apiMocks.getCommunityState.mockRejectedValue(
          new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
        ),
    },
    {
      name: 'a failed admin state read',
      authority: 'Coves admin' as const,
      reason: 'social.coves.moderation.defs#reasonSpam',
      setup: () =>
        apiMocks.getSubjectState.mockRejectedValue(
          new XrpcError(503, 'ModerationUnavailable', 'Unavailable'),
        ),
    },
  ])(
    'B6: $name offers Retry and keeps both Act as options disabled',
    async ({ authority, reason, setup }) => {
      setup()
      await openChoice()
      await actAs(authority)
      chooseReason(reason)
      button('Remove')?.click()

      await vi.waitFor(() => {
        client.flushSync()
        expect(button('Retry')).toBeDefined()
      })
      expect(authorityRadio('Community').disabled).toBe(true)
      expect(authorityRadio('Coves admin').disabled).toBe(true)
    },
  )
})

describe('authority choice retract-label copy', () => {
  async function openRetractLabelChoice() {
    const Modal = (await import('./AdminActionModal.svelte')).default
    const request = choiceRequest('remove', 'post', COMMUNITY)
    const props: { open: boolean } & AuthorityChoiceRequest<Item> = {
      open: true,
      ...request,
      communityAction: { ...request.communityAction, mode: 'retract-label' },
    }
    mounted = client.mount(Modal, { target, props, intro: false })
    client.flushSync()
    expect(dialog()).not.toBeNull()
  }

  it('the pending Confirm uses the retract-label copy, not a raw key', async () => {
    const roles = deferred<ActorRoles>()
    apiMocks.getActorRoles.mockReturnValue(roles.promise)
    await openRetractLabelChoice()

    expect(button('Remove label')?.disabled).toBe(true)
    expect(textOf(dialog())).not.toContain('moderation.communityAction')
  })

  it('Community shows the retract-label title, not a raw key', async () => {
    await openRetractLabelChoice()

    expect(await settledAuthority()).toBe('Community')
    expect(textOf(dialog())).toContain('Remove NSFW label')
    expect(textOf(dialog())).not.toContain('moderation.communityAction')
  })
})
