// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'svelte'
import type { CovesClient } from '$lib/api/coves/client'
import type {
  AtUri,
  CID,
  ModeratedPost,
  ModerationSubjectState,
  PostView,
  PostViewUnion,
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
  invalidate: vi.fn().mockResolvedValue(undefined),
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
  getComments: vi.fn<CovesClient['getComments']>(),
}))
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({
    getPost: apiMocks.getPost,
    getComments: apiMocks.getComments,
  }),
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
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
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
}))

import { ReactiveState } from '$lib/app/util/reactive.svelte'
import { modals } from '$lib/feature/moderation/moderation.svelte'
import PostPage from './+page.svelte'

const postUri = 'at://did:plc:author/social.coves.community.post/one' as AtUri
const community = {
  did: 'did:plc:community' as DID,
  handle: 'community.test' as Handle,
  name: 'garden',
  displayName: 'The Garden Club',
}
const livePost: PostView = {
  uri: postUri,
  cid: 'bafypage-old' as CID,
  rkey: 'one',
  indexedAt: '2026-10-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
  community,
  record: {
    $type: 'social.coves.community.post',
    author: 'did:plc:author' as DID,
    community: 'did:plc:community' as DID,
    title: 'Page visible title',
    content: 'Page visible body',
    createdAt: '2026-10-01T00:00:00Z',
  },
  embed: {
    $type: 'social.coves.embed.external#view',
    external: {
      uri: 'https://page.example.test/story',
      title: 'Page external story',
    },
  },
  viewer: { saved: false, moderation: ['remove', 'label'] },
  stats: { upvotes: 0, downvotes: 0, score: 0, commentCount: 1 },
}
const moderatedPost: ModeratedPost = {
  $type: 'social.coves.community.post.defs#moderatedPost',
  uri: postUri,
  moderation: {
    state: 'removed',
    sources: [
      { authorityDid: 'did:plc:instance' as DID, scope: { kind: 'instance' } },
    ],
  },
  community,
  viewer: { moderation: ['restore'] },
}
const removedState: ModerationSubjectState = {
  subject: postUri,
  version: 'removed-version-2',
  recordState: 'present',
  moderation: moderatedPost.moderation,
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
  apiMocks.getComments.mockReset()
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
  const { unavailablePosts } =
    await import('$lib/feature/post/unavailable-posts.svelte')
  unavailablePosts.clear()
  modals.adminAction = { open: false, request: undefined }
  vi.unstubAllGlobals()
})

function menuItems(): HTMLButtonElement[] {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>(
      '.portal-mount button[role="menuitem"]',
    ),
  ]
}

function backAnchor(): HTMLAnchorElement | undefined {
  return [...target.querySelectorAll<HTMLAnchorElement>('a')].find(
    (anchor) => anchor.getAttribute('aria-label') === english.common.back,
  )
}

async function mountPage() {
  const value = {
    post: { ...livePost },
    comments: Promise.resolve({
      comments: [
        {
          comment: {
            uri: 'at://did:plc:commenter/social.coves.community.comment/one' as AtUri,
            cid: 'bafycommentone' as CID,
            createdAt: '2026-10-01T00:01:00Z',
            indexedAt: '2026-10-01T00:01:00Z',
            author: {
              did: 'did:plc:commenter' as DID,
              handle: 'commenter.test' as Handle,
            },
            post: { uri: postUri, cid: 'bafypage-old' as CID },
            parent: { uri: postUri, cid: 'bafypage-old' as CID },
            record: {
              $type: 'social.coves.community.comment' as const,
              content: 'One ordinary comment',
              reply: {
                root: { uri: postUri, cid: 'bafypage-old' as CID },
                parent: { uri: postUri, cid: 'bafypage-old' as CID },
              },
              createdAt: '2026-10-01T00:01:00Z',
            },
            stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
          },
        },
      ],
    }),
    params: {
      postUri,
      comments: { post: postUri, sort: 'hot', depth: 3, limit: 50 },
      thread: {},
    },
  }
  const data = { data: new ReactiveState(value) }
  mounted = client.mount(PostPage, {
    target,
    intro: false,
    props: { data: data as unknown as ComponentProps<typeof PostPage>['data'] },
  })
  client.flushSync()
  await vi.waitFor(() => {
    client.flushSync()
    expect(target.querySelector('#comments')).not.toBeNull()
  })
  expect(target.textContent).toContain('Page visible title')
  expect(target.textContent).toContain('Page visible body')
  expect(target.textContent).toContain('author.test')
  expect(target.textContent).toContain('Page external story')
  return data
}

async function openMenu(): Promise<void> {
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

async function chooseRemove() {
  await openMenu()
  const remove = menuItems().find(
    (button) =>
      button.textContent?.trim() === english.moderation.adminAction.remove.menu,
  )
  expect(remove, 'authorized post has a Remove menu item').toBeDefined()
  if (!remove) throw new Error('Missing Remove menu item')
  remove.click()
  client.flushSync()
  const request = modals.adminAction.request
  expect(request).toBeDefined()
  if (!request) throw new Error('Missing admin action request')
  await vi.waitFor(() => {
    client.flushSync()
    expect(menuItems()).toEqual([])
  })
  return request
}

describe('removing a post on its full page (route component level)', () => {
  it.each([
    {
      case: 'B10a: moderated re-read',
      item: moderatedPost,
      title: english.post.unavailable.removedTitle,
      reason: english.post.unavailable.moderated,
      community: true,
    },
    {
      case: 'B10b: notFound re-read',
      item: { uri: postUri, notFound: true } as const,
      title: english.post.unavailable.unavailableTitle,
      reason: english.post.unavailable.notFound,
      community: false,
    },
  ])(
    '$case replaces the thread and comments with the unavailable page',
    async ({ item, title, reason, community: showsCommunity }) => {
      await mountPage()
      apiMocks.getPost.mockResolvedValueOnce(item as PostViewUnion)
      const request = await chooseRemove()
      const refreshed = await request.refresh(request.subject)
      request.onSettled({
        code: 'Applied',
        item: refreshed,
        result: { outcome: 'applied', state: removedState },
      })
      client.flushSync()

      expect(target.querySelector('h1')?.textContent).toContain(title)
      expect(target.textContent).toContain(reason)
      if (showsCommunity) {
        expect(target.textContent).toContain(
          english.post.unavailable.community.replace(
            '{{default}}',
            'The Garden Club',
          ),
        )
      }
      expect(target.querySelector('#comments')).toBeNull()
      if (showsCommunity) {
        expect(document.title).toBe(english.post.unavailable.removedTitle)
        expect(document.title).not.toBe('Page visible title')
        expect(backAnchor()).toBeDefined()
      }
    },
  )

  it('B10c: a live re-read updates the page model without closing the admin action', async () => {
    const data = await mountPage()
    const request = await chooseRemove()
    request.onRefreshed({
      kind: 'live',
      post: {
        ...livePost,
        cid: 'bafypage-new-cid' as CID,
        record: {
          ...livePost.record,
          $type: 'social.coves.community.post',
          author: 'did:plc:author' as DID,
          community: 'did:plc:community' as DID,
          createdAt: '2026-10-01T00:00:00Z',
          title: 'Page edited title',
          content: 'Page edited body',
        },
      },
    })
    client.flushSync()

    expect(target.textContent).toContain('Page edited title')
    expect(target.textContent).toContain('Page edited body')
    expect(target.textContent).not.toContain('Page visible title')
    expect(target.textContent).not.toContain('Page visible body')
    expect(data.data.value.post.cid).toBe('bafypage-new-cid')
    expect(modals.adminAction.open).toBe(true)
    expect(modals.adminAction.request).toBe(request)
  })
})
