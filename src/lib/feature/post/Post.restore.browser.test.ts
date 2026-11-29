// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  FeedViewPost,
  ModerationSubjectState,
  PostView,
} from '$lib/api/coves/types'
import type { DID, Handle } from '$lib/types/atproto'
import english from '$lib/app/state/i18n/en.json'
import { modals } from '$lib/feature/moderation/moderation.svelte'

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
    url: new URL('http://localhost/c/community.test/post/author.test/one'),
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  pushState: vi.fn(),
  replaceState: vi.fn(),
}))
const profile = vi.hoisted(() => ({
  isAuthenticated: true,
  meta: { profile: 'reader' },
  current: {
    type: 'authenticated',
    did: 'did:plc:reader',
    handle: 'reader.test',
    jwt: 'authenticated',
  },
}))
vi.mock('$lib/app/state/auth.svelte', () => ({ profile }))
const apiMocks = vi.hoisted(() => ({
  getPost: vi.fn<CovesClient['getPost']>(),
}))
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ getPost: apiMocks.getPost }),
}))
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

const middleUri =
  'at://did:plc:middle/social.coves.community.post/middle' as AtUri
const community = {
  did: 'did:plc:community' as DID,
  handle: 'community.test' as Handle,
  name: 'garden',
  displayName: 'The Garden Club',
}

function livePost(rkey: string, title: string, body: string): PostView {
  return {
    uri: `at://did:plc:${rkey}/social.coves.community.post/${rkey}` as AtUri,
    cid: `bafy${rkey}` as CID,
    rkey,
    indexedAt: '2026-10-01T00:00:00Z',
    createdAt: '2026-10-01T00:00:00Z',
    author: {
      did: `did:plc:${rkey}` as DID,
      handle: `${rkey}.test` as Handle,
    },
    community,
    record: {
      $type: 'social.coves.community.post',
      author: `did:plc:${rkey}` as DID,
      community: 'did:plc:community' as DID,
      title,
      content: body,
      createdAt: '2026-10-01T00:00:00Z',
    },
    embed: {
      $type: 'social.coves.embed.external#view',
      external: {
        uri: `https://${rkey}.example.test/story`,
        title: `${rkey} external story`,
      },
    },
    viewer: {
      saved: false,
      moderation: rkey === 'middle' ? ['remove', 'label'] : [],
    },
  }
}

function initialPosts(): FeedViewPost[] {
  return [
    { post: livePost('first', 'First visible title', 'First visible body') },
    { post: livePost('middle', 'Middle visible title', 'Middle visible body') },
    { post: livePost('last', 'Last visible title', 'Last visible body') },
  ]
}

const restoredPost: PostView = {
  ...livePost('middle', 'Restored title', 'Restored body'),
  cid: 'bafyrestored' as CID,
  viewer: { saved: false, moderation: ['remove', 'label'] },
}
const clearedState: ModerationSubjectState = {
  subject: middleUri,
  version: 'restored-version',
  recordState: 'present',
  moderation: { state: 'clear' },
}
const restoreCopy = (
  english.moderation.adminAction
    .restore as typeof english.moderation.adminAction.restore & {
    post?: {
      applied?: string
      unchanged?: string
      stillUnavailable?: string
      refreshFailed?: string
    }
  }
).post

function copy(
  key: 'applied' | 'unchanged' | 'stillUnavailable' | 'refreshFailed',
): string {
  const value = restoreCopy?.[key]
  expect(value, `en.json moderation.adminAction.restore.post.${key}`).toEqual(
    expect.any(String),
  )
  return value as string
}

function communityText(): string {
  const template = english.post.unavailable.community
  expect(template).toEqual(expect.any(String))
  return template.replace('{{default}}', 'The Garden Club')
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let previousView: 'cozy' | 'compact'

beforeEach(async () => {
  for (const value of [
    english.post.unavailable.moderated,
    english.post.unavailable.notFound,
    english.post.actions.more.label,
    english.moderation.adminAction.restore.menu,
    english.moderation.adminAction.remove.menu,
  ])
    expect(value).toEqual(expect.any(String))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  apiMocks.getPost.mockReset()
  toast.mockReset()
  const { settings } = await import('$lib/app/state/settings.svelte')
  previousView = settings.view
  settings.view = 'cozy'
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
}, 30_000)

afterEach(async () => {
  const component = mounted
  mounted = undefined
  if (component) await client.unmount(component, { outro: false })
  target.remove()
  const { settings } = await import('$lib/app/state/settings.svelte')
  settings.view = previousView
  const { feeds } = await import('$lib/feature/feeds/feed.svelte')
  feeds.clear()
  const { unavailablePosts } = await import('./unavailable-posts.svelte')
  unavailablePosts.clear()
  modals.adminAction = { open: false, request: undefined }
  vi.unstubAllGlobals()
})

async function mountFeed(
  moderation: ('restore' | 'remove' | 'label')[] = ['restore'],
) {
  const { unavailablePosts } = await import('./unavailable-posts.svelte')
  unavailablePosts.set(middleUri, {
    kind: 'unavailable',
    reason: 'moderated',
    community,
    moderation,
  })
  const { settings } = await import('$lib/app/state/settings.svelte')
  const Harness = (await import('./feed/PostFeed.test-harness.svelte')).default
  mounted = client.mount(Harness, {
    target,
    intro: false,
    props: { initialPosts: initialPosts() },
  })
  client.flushSync()
  for (const [rkey, title, body] of [
    ['first', 'First visible title', 'First visible body'],
    ['last', 'Last visible title', 'Last visible body'],
  ]) {
    const slot = postSlot(
      `at://did:plc:${rkey}/social.coves.community.post/${rkey}`,
    )
    expect(slot.textContent).toContain(title)
    expect(slot.textContent).toContain(`${rkey}.test`)
    // Compact rows show neither the body nor the external card's title.
    if (settings.view === 'cozy') {
      expect(slot.textContent).toContain(body)
      expect(slot.textContent).toContain(`${rkey} external story`)
    }
  }
  expect(middleSlot().textContent).toContain(english.post.unavailable.moderated)
  expect(middleSlot().textContent).toContain(communityText())
  expect(middleSlot().textContent).not.toContain('Middle visible title')
  return mounted as typeof mounted & { currentPosts(): PostView[] }
}

function postSlot(uri: string): HTMLLIElement {
  const slot = [
    ...target.querySelectorAll<HTMLLIElement>('li[data-post-uri]'),
  ].find((row) => row.dataset.postUri === uri)
  if (!slot) throw new Error(`Missing post slot ${uri}`)
  return slot
}

function middleSlot(): HTMLLIElement {
  return postSlot(middleUri)
}

function menuItems(): HTMLButtonElement[] {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    ),
  ]
}

async function openMenu(): Promise<void> {
  const label = english.post.actions.more.label
  expect(label).toEqual(expect.any(String))
  const trigger = middleSlot().querySelector<HTMLButtonElement>(
    `button[title="${label}"]`,
  )
  expect(
    trigger,
    'middle tombstone has a Restore actions trigger',
  ).not.toBeNull()
  trigger?.click()
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems().map((item) => item.textContent?.trim())).toContain(
      english.moderation.adminAction.restore.menu,
    )
  })
}

async function chooseRestore() {
  await openMenu()
  const label = english.moderation.adminAction.restore.menu
  expect(label).toEqual(expect.any(String))
  const restore = menuItems().find((item) => item.textContent?.trim() === label)
  expect(restore, 'middle tombstone has a Restore menu item').toBeDefined()
  restore?.click()
  client.flushSync()
  const request = modals.adminAction.request
  expect(request, 'Restore opens an admin action request').toBeDefined()
  if (!request) throw new Error('Missing Restore request')
  expect(request.mode).toBe('restore')
  if (request.mode !== 'restore') throw new Error('Expected a Restore request')
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems()).toEqual([])
  })
  return request
}

describe('restoring a tombstoned post in a three-post feed', () => {
  it('B3: offers only Restore moderation on the middle tombstone and opens a URI-only request', async () => {
    await mountFeed()
    await openMenu()
    const labels = menuItems().map((item) => item.textContent?.trim())
    expect(labels).toContain(english.moderation.adminAction.restore.menu)
    expect(labels).not.toContain(english.moderation.adminAction.remove.menu)
    const restore = menuItems().find(
      (item) =>
        item.textContent?.trim() ===
        english.moderation.adminAction.restore.menu,
    )
    expect(restore).toBeDefined()
    restore?.click()
    client.flushSync()
    expect(modals.adminAction.open).toBe(true)
    expect(modals.adminAction.request?.mode).toBe('restore')
    expect(modals.adminAction.request?.subject).toEqual({
      kind: 'post',
      uri: middleUri,
    })
  })

  it.each([{ leftAlign: false }, { leftAlign: true }])(
    'B3: compact view (leftAlign $leftAlign) keeps the tombstone text and Restore actions in one full-width grid child',
    async ({ leftAlign }) => {
      const { settings } = await import('$lib/app/state/settings.svelte')
      const previousLeftAlign = settings.leftAlign
      settings.view = 'compact'
      settings.leftAlign = leftAlign
      try {
        await mountFeed()
        const article = middleSlot().querySelector('article')
        expect(article?.classList.contains('compact')).toBe(true)
        const children = [...(article?.children ?? [])]
        expect(children).toHaveLength(1)
        const [tombstone] = children
        expect(tombstone.textContent).toContain(
          english.post.unavailable.moderated,
        )
        expect(
          tombstone.querySelector(
            `button[title="${english.post.actions.more.label}"]`,
          ),
        ).not.toBeNull()
        expect((tombstone as HTMLElement).style.gridColumn).toBe('1 / -1')
      } finally {
        settings.leftAlign = previousLeftAlign
      }
    },
  )

  it.each([
    {
      case: 'no permissions',
      moderation: [] as ('restore' | 'remove' | 'label')[],
    },
    {
      case: 'only remove and label',
      moderation: ['remove', 'label'] as ('restore' | 'remove' | 'label')[],
    },
  ])(
    'B3: $case offers no Restore actions on the tombstone',
    async ({ moderation }) => {
      await mountFeed(moderation)
      expect(
        middleSlot().querySelector(
          `button[title="${english.post.actions.more.label}"]`,
        ),
      ).toBeNull()
      expect(menuItems()).toEqual([])
    },
  )

  it('B6: Applied re-reads the middle post and restores its current moderation controls', async () => {
    const harness = await mountFeed()
    apiMocks.getPost.mockResolvedValueOnce(restoredPost)
    const request = await chooseRestore()
    const item = await request.refresh(request.subject)
    expect(apiMocks.getPost).toHaveBeenCalledWith(middleUri)
    expect(item).toEqual({ kind: 'live', post: restoredPost })
    request.onSettled({
      code: 'Applied',
      item,
      result: { outcome: 'applied', state: clearedState },
    })
    client.flushSync()

    expect(middleSlot().textContent).toContain('Restored title')
    expect(middleSlot().textContent).not.toContain(
      english.post.unavailable.moderated,
    )
    expect(middleSlot().textContent).not.toContain('Middle visible title')
    expect(harness.currentPosts()[1]).toEqual(restoredPost)
    for (const [rkey, title, body] of [
      ['first', 'First visible title', 'First visible body'],
      ['last', 'Last visible title', 'Last visible body'],
    ]) {
      const slot = postSlot(
        `at://did:plc:${rkey}/social.coves.community.post/${rkey}`,
      )
      expect(slot.textContent).toContain(title)
      expect(slot.textContent).toContain(body)
    }
    await openLiveMiddleMenu()
    expect(menuItems().map((button) => button.textContent?.trim())).toContain(
      english.moderation.adminAction.remove.menu,
    )
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: copy('applied'),
    })
  })

  it.each([
    { code: 'Applied' as const, outcome: 'applied' as const },
    { code: 'Unchanged' as const, outcome: 'unchanged' as const },
    { code: 'AppliedRefreshFailed' as const, outcome: 'applied' as const },
    { code: 'RestoredStillUnavailable' as const, outcome: 'applied' as const },
  ])(
    'B7: $code clears cached feeds after settling',
    async ({ code, outcome }) => {
      await mountFeed()
      const request = await chooseRestore()
      const { feeds, Feed } = await import('$lib/feature/feeds/feed.svelte')
      feeds.set('/', new Feed<unknown, unknown>(async () => undefined))
      expect(feeds.size).toBeGreaterThan(0)
      if (code === 'AppliedRefreshFailed')
        request.onSettled({
          code,
          state: clearedState,
          result: { outcome, state: clearedState },
        })
      else if (code === 'RestoredStillUnavailable')
        request.onSettled({
          code,
          item: { kind: 'unavailable', reason: 'notFound' },
          result: { outcome, state: clearedState },
        })
      else
        request.onSettled({
          code,
          item: { kind: 'live', post: restoredPost },
          result: { outcome, state: clearedState },
        })
      client.flushSync()
      expect(feeds.size).toBe(0)
    },
  )

  it('B8: Unchanged displays the live re-read and the unchanged success', async () => {
    await mountFeed()
    const request = await chooseRestore()
    request.onSettled({
      code: 'Unchanged',
      item: { kind: 'live', post: restoredPost },
      result: { outcome: 'unchanged', state: clearedState },
    })
    client.flushSync()
    expect(middleSlot().textContent).toContain('Restored title')
    expect(middleSlot().textContent).not.toContain(
      english.post.unavailable.moderated,
    )
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      content: copy('unchanged'),
    })
    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({ content: copy('applied') }),
    )
  })

  it.each([
    {
      case: 'notFound re-read',
      item: { kind: 'unavailable' as const, reason: 'notFound' as const },
    },
    { case: 'no re-read item', item: undefined },
  ])(
    'B9b: $case leaves the appropriate unavailable slot and warns',
    async ({ item }) => {
      await mountFeed()
      const request = await chooseRestore()
      request.onSettled({
        code: 'RestoredStillUnavailable',
        ...(item ? { item } : {}),
        result: { outcome: 'applied', state: clearedState },
      })
      client.flushSync()
      if (item) {
        expect(middleSlot().textContent).toContain(
          english.post.unavailable.notFound,
        )
        expect(
          middleSlot().querySelector(
            `button[title="${english.post.actions.more.label}"]`,
          ),
        ).toBeNull()
      } else {
        expect(middleSlot().textContent).toContain(
          english.post.unavailable.moderated,
        )
        expect(middleSlot().textContent).toContain(communityText())
      }
      expect(middleSlot().textContent).not.toContain('Restored title')
      expect(toast).toHaveBeenCalledWith({
        type: 'warning',
        content: copy('stillUnavailable'),
      })
    },
  )

  it('B10b: a failed re-read replaces the feed tombstone with a reload prompt', async () => {
    await mountFeed()
    const request = await chooseRestore()
    request.onSettled({
      code: 'AppliedRefreshFailed',
      state: clearedState,
      result: { outcome: 'applied', state: clearedState },
    })
    client.flushSync()
    const reload = english.moderation.adminAction.restore.reloadToSee
    expect(reload).toEqual(expect.any(String))
    expect(middleSlot().textContent).toContain(reload)
    expect(middleSlot().textContent).toContain(communityText())
    expect(middleSlot().textContent).not.toContain(
      english.post.unavailable.moderated,
    )
    expect(
      middleSlot().querySelector(
        `button[title="${english.post.actions.more.label}"]`,
      ),
    ).toBeNull()
    expect(toast).toHaveBeenCalledWith({
      type: 'warning',
      content: copy('refreshFailed'),
    })
  })

  it('B11b: a notFound re-read updates only the middle slot while the modal stays open', async () => {
    await mountFeed()
    const request = await chooseRestore()
    const item = { kind: 'unavailable' as const, reason: 'notFound' as const }
    expect(request.subjectOf(item)).toEqual({ kind: 'post', uri: middleUri })
    expect(request.subjectOf({ kind: 'live', post: restoredPost })).toEqual({
      kind: 'post',
      uri: middleUri,
      cid: restoredPost.cid,
    })
    request.onRefreshed(item)
    client.flushSync()
    expect(middleSlot().textContent).toContain(
      english.post.unavailable.notFound,
    )
    expect(middleSlot().textContent).not.toContain(
      english.post.unavailable.moderated,
    )
    expect(
      postSlot('at://did:plc:first/social.coves.community.post/first')
        .textContent,
    ).toContain('First visible title')
    expect(
      postSlot('at://did:plc:first/social.coves.community.post/first')
        .textContent,
    ).toContain('First visible body')
    expect(
      postSlot('at://did:plc:last/social.coves.community.post/last')
        .textContent,
    ).toContain('Last visible title')
    expect(
      postSlot('at://did:plc:last/social.coves.community.post/last')
        .textContent,
    ).toContain('Last visible body')
    expect(modals.adminAction.open).toBe(true)
    expect(modals.adminAction.request).toBe(request)
  })
})

async function openLiveMiddleMenu(): Promise<void> {
  const label = english.post.actions.more.label
  expect(label).toEqual(expect.any(String))
  const trigger = middleSlot().querySelector<HTMLButtonElement>(
    `button[title="${label}"]`,
  )
  expect(trigger, 'restored middle post has an actions trigger').not.toBeNull()
  trigger?.click()
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems().map((button) => button.textContent?.trim())).toContain(
      english.moderation.adminAction.remove.menu,
    )
  })
}
