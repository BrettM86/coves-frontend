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

const uri = 'at://did:plc:author/social.coves.community.post/one' as AtUri
const cid = 'bafypostone' as CID
const livePost: PostView = {
  uri,
  cid,
  rkey: 'one',
  indexedAt: '2026-10-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
  community: {
    did: 'did:plc:community' as DID,
    handle: 'community.test' as Handle,
    name: 'Community',
  },
  record: {
    $type: 'social.coves.community.post',
    author: 'did:plc:author' as DID,
    community: 'did:plc:community' as DID,
    title: 'A post to moderate',
    content: 'Visible post body',
    createdAt: '2026-10-01T00:00:00Z',
  },
}
const otherPost: PostView = {
  ...livePost,
  uri: 'at://did:plc:author/social.coves.community.post/two' as AtUri,
  cid: 'bafyposttwo' as CID,
  rkey: 'two',
}
const removedState: ModerationSubjectState = {
  subject: uri,
  version: 'removed-version-2',
  recordState: 'present',
  moderation: { state: 'removed' },
}

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let previousView: 'cozy' | 'compact'

beforeEach(async () => {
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
  const { unavailablePosts } = await import('../unavailable-posts.svelte')
  unavailablePosts.clear()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  modals.adminAction = { open: false, request: undefined }
  vi.unstubAllGlobals()
})

async function mountPost(viewer: PostView['viewer']): Promise<void> {
  const Harness = (await import('../feed/PostFeed.test-harness.svelte')).default
  const initialPosts: FeedViewPost[] = [
    { post: { ...livePost, ...(viewer ? { viewer } : {}) } },
  ]
  mounted = client.mount(Harness, {
    target,
    props: { initialPosts },
    intro: false,
  })
  client.flushSync()
  expect(target.textContent).toContain('A post to moderate')
  expect(target.textContent).toContain('Visible post body')
  expect(target.textContent).toContain('author.test')
}

function menuItems(): HTMLButtonElement[] {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    ),
  ]
}

async function openMenu(
  viewer: PostView['viewer'],
  afterMount?: () => void,
): Promise<void> {
  await mountPost(viewer)
  afterMount?.()
  const trigger = target.querySelector<HTMLButtonElement>(
    `button[title="${english.post.actions.more.label}"]`,
  )
  if (!trigger) throw new Error('Missing post actions menu trigger')
  trigger.click()
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems().map((button) => button.textContent?.trim())).toContain(
      english.post.actions.more.reportPost,
    )
  })
}

async function chooseRemove(afterMount?: () => void) {
  await openMenu({ saved: false, moderation: ['remove', 'label'] }, afterMount)
  const remove = menuItems().find(
    (button) =>
      button.textContent?.trim() === english.moderation.adminAction.remove.menu,
  )
  expect(remove, 'authorized post has a Remove menu item').toBeDefined()
  if (!remove) throw new Error('Missing Remove menu item')
  remove.click()
  client.flushSync()
  const { modals } = await import('$lib/feature/moderation/moderation.svelte')
  const request = modals.adminAction.request
  expect(request).toBeDefined()
  if (!request) throw new Error('Missing admin action request')
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems()).toEqual([])
  })
  return request
}

describe('post action menu removal', () => {
  it('B1: exposes the translated Remove entry for a permitted post', async () => {
    await openMenu({ saved: false, moderation: ['remove', 'label'] })

    expect(menuItems().map((button) => button.textContent?.trim())).toContain(
      english.moderation.adminAction.remove.menu,
    )
  })

  it.each([
    { case: 'omitted viewer.moderation', viewer: { saved: false } },
    {
      case: 'empty viewer.moderation',
      viewer: { saved: false, moderation: [] },
    },
    {
      case: 'viewer.moderation without remove',
      viewer: { saved: false, moderation: ['restore', 'label'] },
    },
  ])('B1 guard: no Remove entry for $case', async ({ viewer }) => {
    await openMenu(viewer)

    expect(
      menuItems().map((button) => button.textContent?.trim()),
    ).not.toContain(english.moderation.adminAction.remove.menu)
  })

  it('B2: opens a post-scoped removal request with re-read and subject mapping', async () => {
    apiMocks.getPost.mockResolvedValueOnce(livePost)
    const request = await chooseRemove()
    const { modals } = await import('$lib/feature/moderation/moderation.svelte')

    expect(modals.adminAction.open).toBe(true)
    expect(request.mode).toBe('remove')
    expect(request.subject).toEqual({
      kind: 'post',
      uri: 'at://did:plc:author/social.coves.community.post/one',
      cid: 'bafypostone',
    })
    expect(await request.refresh(request.subject)).toEqual({
      kind: 'live',
      post: livePost,
    })
    expect(request.subjectOf({ kind: 'live', post: otherPost })).toEqual({
      kind: 'post',
      uri: 'at://did:plc:author/social.coves.community.post/two',
      cid: 'bafyposttwo',
    })
    expect(
      request.subjectOf({ kind: 'unavailable', reason: 'removed' }),
    ).toBeUndefined()
  })

  it.each([
    {
      case: 'Applied with a live item',
      outcome: {
        code: 'Applied' as const,
        item: { kind: 'live' as const, post: livePost },
        result: { outcome: 'applied' as const, state: removedState },
      },
    },
    {
      case: 'Unchanged with a removed item',
      outcome: {
        code: 'Unchanged' as const,
        item: { kind: 'unavailable' as const, reason: 'removed' as const },
        result: { outcome: 'unchanged' as const, state: removedState },
      },
    },
    {
      case: 'AppliedRefreshFailed',
      outcome: {
        code: 'AppliedRefreshFailed' as const,
        state: removedState,
        result: { outcome: 'applied' as const, state: removedState },
      },
    },
  ])('B4: clears the cached feeds after $case', async ({ outcome }) => {
    const { Feed, feeds } = await import('$lib/feature/feeds/feed.svelte')
    const request = await chooseRemove(() => {
      feeds.set('/', new Feed<unknown, unknown>(async () => ({})))
      expect(feeds.size).toBeGreaterThan(0)
    })

    request.onSettled(outcome)
    client.flushSync()
    expect(feeds.size).toBe(0)
  })
})
